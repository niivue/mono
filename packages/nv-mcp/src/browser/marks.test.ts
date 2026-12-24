import { describe, expect, it, mock } from 'bun:test'
import NiiVue, {
  generateShape,
  measureAnnotation,
  NVSlideAnnotations,
} from '@niivue/niivue'

import { baseView, hostOf } from '../testing/fake-view'
import { markHandlers } from './marks'
import type { Annotation, View } from './view'

const note = (id: string, extra: Partial<Annotation> = {}): Annotation => ({
  id,
  label: 1,
  group: 'lesions',
  sliceType: 0,
  slicePosition: 0.5,
  polygons: [
    [
      [0, 0],
      [1, 0],
      [1, 1],
    ],
  ],
  style: { color: [1, 0, 0, 1] },
  ...extra,
})

/** A view keeping annotations as NiiVue's model would. */
function markView(overrides: Partial<View> = {}) {
  const annotations: Annotation[] = [note('a1'), note('a2', { text: 'two' })]
  const view = baseView({
    annotations,
    selectedAnnotation: null,
    addAnnotation: mock((a: Annotation) => {
      annotations.push(a)
    }),
    removeAnnotation: mock((id: string) => {
      annotations.splice(
        annotations.findIndex((a) => a.id === id),
        1,
      )
    }),
    removeAnnotations: mock((ids: readonly string[]) => {
      for (const id of ids)
        annotations.splice(
          annotations.findIndex((a) => a.id === id),
          1,
        )
    }),
    clearAnnotations: mock(() => {
      annotations.splice(0)
    }),
    selectAnnotation: mock((id: string | null) => {
      view.selectedAnnotation = id
    }),
    setAnnotationText: mock((id: string, text: string) => {
      const found = annotations.find((a) => a.id === id)
      if (found) found.text = text
    }),
    annotationUndo: mock(),
    annotationRedo: mock(),
    getAnnotationsJSON: () => JSON.stringify(annotations),
    loadAnnotationsJSON: mock((json: string) => {
      annotations.splice(0, annotations.length, ...JSON.parse(json))
    }),
    annotationsToSVG: mock(() => '<svg/>'),
    ...overrides,
  })
  return view
}

describe('edit_drawing', () => {
  it('creates, undoes, closes and loads the drawing', async () => {
    const view = baseView({
      createEmptyDrawing: mock(),
      drawUndo: mock(),
      closeDrawing: mock(),
      loadDrawing: mock(async (url: string) => url.endsWith('fits.nii')),
    })
    const { edit_drawing } = markHandlers(hostOf(view))
    expect(await edit_drawing({ action: 'create' })).toEqual({
      action: 'create',
    })
    expect(view.createEmptyDrawing).toHaveBeenCalledTimes(1)
    await edit_drawing({ action: 'undo' })
    await edit_drawing({ action: 'close' })
    expect(view.drawUndo).toHaveBeenCalledTimes(1)
    expect(view.closeDrawing).toHaveBeenCalledTimes(1)
    expect(
      await edit_drawing({ action: 'load', url: 'https://x/fits.nii' }),
    ).toEqual({ action: 'load' })
    await expect(
      edit_drawing({ action: 'load', url: 'https://x/other.nii' }),
    ).rejects.toThrow(
      'The drawing at https://x/other.nii could not be loaded: it is not a uint8 label image voxel-aligned with the base volume, or a later drawing call replaced it.',
    )
    await expect(edit_drawing({ action: 'load' })).rejects.toThrow(
      'Loading a drawing needs a url.',
    )
    expect(view.drawScene).toHaveBeenCalledTimes(4)
  })

  it('bucket-fills in a plane or in 3D', async () => {
    const view = baseView({ drawRedo: mock(), drawBucketFill: mock(() => 7) })
    const { edit_drawing } = markHandlers(hostOf(view))
    expect(
      await edit_drawing({
        action: 'bucket',
        start_mm: [1, 2, 3],
        slice: 'coronal',
      }),
    ).toEqual({ action: 'bucket', filled: 7 })
    await edit_drawing({ action: 'bucket', start_mm: [1, 2, 3] })
    expect(view.drawBucketFill).toHaveBeenNthCalledWith(1, [1, 2, 3], 1)
    expect(view.drawBucketFill).toHaveBeenNthCalledWith(2, [1, 2, 3], undefined)
  })

  it('fills a shape in the drawing', async () => {
    const view = baseView({ drawShapeFill: mock(() => true) })
    const { edit_drawing } = markHandlers(hostOf(view))
    expect(
      await edit_drawing({
        action: 'fill',
        shape: 'sphere',
        start_mm: [1, 2, 3],
        end_mm: [1, 2, 13],
      }),
    ).toEqual({ action: 'fill' })
    await edit_drawing({
      action: 'fill',
      shape: 'rectangle',
      start_mm: [0, 0, 0],
      end_mm: [5, 5, 0],
      slice: 'coronal',
    })
    expect(view.drawShapeFill).toHaveBeenNthCalledWith(
      1,
      2,
      [1, 2, 3],
      [1, 2, 13],
      0,
    )
    expect(view.drawShapeFill).toHaveBeenNthCalledWith(
      2,
      0,
      [0, 0, 0],
      [5, 5, 0],
      1,
    )
    await expect(
      edit_drawing({ action: 'fill', start_mm: [0, 0, 0], end_mm: [1, 1, 1] }),
    ).rejects.toThrow(
      'Filling needs a shape: one of rectangle, circle, sphere.',
    )
    await expect(
      edit_drawing({
        action: 'fill',
        shape: 'circle',
        start_mm: [0, 0, 0],
        end_mm: [1, 1, 1],
        slice: 'render',
      }),
    ).rejects.toThrow('A fill lies in an axial, coronal or sagittal slice.')
    const none = baseView({ drawShapeFill: mock(() => false) })
    await expect(
      markHandlers(hostOf(none)).edit_drawing({
        action: 'fill',
        shape: 'circle',
        start_mm: [0, 0, 0],
        end_mm: [1, 1, 1],
      }),
    ).rejects.toThrow('There is no drawing to fill. Create or load one first.')
  })

  it('traces the drawing as svg for a slice', async () => {
    const view = baseView({
      drawingToSVG: mock((sliceType?: number, index?: number) =>
        index === 99
          ? null
          : `<svg data-slice="${sliceType}" data-index="${index}"/>`,
      ),
    })
    const { edit_drawing } = markHandlers(hostOf(view))
    expect(
      await edit_drawing({ action: 'svg', slice: 'Coronal', slice_index: 12 }),
    ).toEqual({ action: 'svg', svg: '<svg data-slice="1" data-index="12"/>' })
    await expect(
      edit_drawing({ action: 'svg', slice_index: 99 }),
    ).rejects.toThrow('There is no drawing to trace.')
    await expect(
      edit_drawing({ action: 'svg', slice: 'oblique' }),
    ).rejects.toThrow('Unknown slice "oblique". One of: axial, coronal')
    expect(view.drawScene).not.toHaveBeenCalled()
  })

  it('refuses no action, no volume, and a page that cannot draw', async () => {
    const { edit_drawing } = markHandlers(hostOf(baseView()))
    await expect(edit_drawing({})).rejects.toThrow(
      'edit_drawing needs an action: one of create, load, undo, redo, close, svg, fill, bucket.',
    )
    await expect(edit_drawing({ action: 'create' })).rejects.toThrow(
      "This page's NiiVue cannot create a drawing.",
    )
    await expect(edit_drawing({ action: 'svg' })).rejects.toThrow(
      "This page's NiiVue cannot trace a drawing as SVG.",
    )
    const empty = markHandlers(hostOf(baseView({ volumes: [] })))
    await expect(empty.edit_drawing({ action: 'create' })).rejects.toThrow(
      'No volume is loaded yet. Call load_volume first.',
    )
  })
})

describe('list_annotations', () => {
  it('lists the annotations with polygon counts, or with polygons, json and svg', () => {
    const view = markView()
    const { list_annotations } = markHandlers(hostOf(view))
    expect(list_annotations({})).toEqual({
      annotations: [
        {
          id: 'a1',
          label: 1,
          group: 'lesions',
          sliceType: 0,
          slice: 'axial',
          slicePosition: 0.5,
          style: { color: [1, 0, 0, 1] },
          polygonCount: 1,
        },
        expect.objectContaining({ id: 'a2', text: 'two', polygonCount: 1 }),
      ],
      selected: null,
      unit: 'mm',
    })
    const full = list_annotations({
      polygons: true,
      json: true,
      svg: true,
      slice: 'sagittal',
      slice_position: 0.25,
    }) as Record<string, unknown>
    expect(
      (full.annotations as Array<{ polygons: unknown[] }>)[0].polygons,
    ).toEqual([
      [
        [0, 0],
        [1, 0],
        [1, 1],
      ],
    ])
    expect(JSON.parse(full.json as string)).toHaveLength(2)
    expect(full.svg).toBe('<svg/>')
    expect(view.annotationsToSVG).toHaveBeenCalledWith(2, 0.25)
  })

  it('refuses a page without annotations, json or svg', () => {
    expect(() => markHandlers(hostOf(baseView())).list_annotations({})).toThrow(
      "This page's NiiVue has no annotations.",
    )
    const partial = markHandlers(hostOf(baseView({ annotations: [] })))
    expect(partial.list_annotations({})).toEqual({
      annotations: [],
      unit: 'mm',
    })
    expect(() => partial.list_annotations({ json: true })).toThrow(
      "This page's NiiVue cannot give its annotations as JSON.",
    )
    expect(() => partial.list_annotations({ svg: true })).toThrow(
      "This page's NiiVue cannot trace its annotations as SVG.",
    )
  })
})

describe('edit_annotations', () => {
  it('sets the style annotations drawn by hand take, keeping fields left out', () => {
    const view = markView({
      annotationStyle: {
        fillColor: [0, 0, 1, 0.3],
        strokeColor: [0, 0, 1, 1],
        strokeWidth: 2,
      },
    })
    const { edit_annotations, list_annotations } = markHandlers(hostOf(view))
    expect(
      edit_annotations({ action: 'set_style', style: { strokeWidth: 4 } }),
    ).toMatchObject({
      action: 'set_style',
      style: {
        fillColor: [0, 0, 1, 0.3],
        strokeColor: [0, 0, 1, 1],
        strokeWidth: 4,
      },
    })
    expect((list_annotations({}) as { style?: unknown }).style).toEqual(
      view.annotationStyle,
    )
    expect(() =>
      edit_annotations({ action: 'set_style', style: { strokeColor: [1] } }),
    ).toThrow('strokeColor must be [r, g, b, a]')
    expect(() =>
      edit_annotations({
        action: 'set_style',
        style: { fillColor: [0, 0, 300, 1] },
      }),
    ).toThrow('fillColor must be [r, g, b, a], each 0 to 1')
    // Only the fields NiiVue reads are kept.
    edit_annotations({
      action: 'set_style',
      style: { strokeWidth: 4, dash: [2, 2] },
    })
    expect(Object.keys(view.annotationStyle ?? {}).sort()).toEqual([
      'fillColor',
      'strokeColor',
      'strokeWidth',
    ])
    expect(() => edit_annotations({ action: 'set_style' })).toThrow(
      'set_style needs style',
    )
    expect(view.annotationStyle?.strokeWidth).toBe(4)
    expect(() =>
      markHandlers(hostOf(markView())).edit_annotations({
        action: 'set_style',
        style: { strokeWidth: 1 },
      }),
    ).toThrow('no style')
  })

  it('removes several by ids, undoable when asked', () => {
    const view = markView()
    const { edit_annotations } = markHandlers(hostOf(view))
    expect(() =>
      edit_annotations({ action: 'remove', ids: ['a1', 'zz'] }),
    ).toThrow('There is no annotation with the id "zz".')
    expect(
      edit_annotations({
        action: 'remove',
        ids: ['a1', 'a2'],
        is_undoable: true,
      }),
    ).toMatchObject({ action: 'remove', count: 0 })
    expect(view.removeAnnotations).toHaveBeenLastCalledWith(['a1', 'a2'], true)
  })

  // A host's multi-shape edit (nv-ohif's contour operations) as one step.
  it('replaces several with new annotations as one undoable step', () => {
    const replaceAnnotations = mock(() => {})
    const view = markView({ replaceAnnotations })
    const { edit_annotations } = markHandlers(hostOf(view))
    expect(() =>
      edit_annotations({ action: 'replace', ids: ['zz'], annotations: [] }),
    ).toThrow('There is no annotation with the id "zz".')
    edit_annotations({
      action: 'replace',
      ids: ['a1', 'a2'],
      annotations: [note('b1')],
      is_undoable: true,
    })
    expect(replaceAnnotations).toHaveBeenLastCalledWith(
      ['a1', 'a2'],
      [expect.objectContaining({ id: 'b1', group: 'lesions' })],
      true,
    )
  })

  it('adds, selects, retitles, removes, clears, undoes, redoes and loads', () => {
    const view = markView()
    const { edit_annotations } = markHandlers(hostOf(view))
    expect(edit_annotations({ action: 'add', annotation: note('a3') })).toEqual(
      {
        action: 'add',
        count: 3,
        selected: null,
      },
    )
    expect(edit_annotations({ action: 'select', id: 'a3' })).toEqual({
      action: 'select',
      id: 'a3',
      count: 3,
      selected: 'a3',
    })
    edit_annotations({ action: 'select' })
    expect(view.selectAnnotation).toHaveBeenLastCalledWith(null)
    edit_annotations({ action: 'set_text', id: 'a1', text: 'one' })
    expect(view.annotations?.[0].text).toBe('one')
    expect(edit_annotations({ action: 'remove', id: 'a2' })).toMatchObject({
      action: 'remove',
      id: 'a2',
      count: 2,
    })
    expect(view.removeAnnotation).toHaveBeenLastCalledWith('a2', false)
    edit_annotations({ action: 'undo' })
    edit_annotations({ action: 'redo' })
    expect(view.annotationUndo).toHaveBeenCalledTimes(1)
    expect(view.annotationRedo).toHaveBeenCalledTimes(1)
    expect(
      edit_annotations({ action: 'load', json: JSON.stringify([note('b1')]) }),
    ).toMatchObject({ action: 'load', count: 1 })
    expect(edit_annotations({ action: 'clear' })).toMatchObject({
      action: 'clear',
      count: 0,
    })
    expect(view.drawScene).toHaveBeenCalledTimes(9)
  })

  it('hands NiiVue each polygon as outer and holes, from a point list or that shape', () => {
    const view = markView()
    const { edit_annotations } = markHandlers(hostOf(view))
    edit_annotations({ action: 'add', annotation: note('p1') })
    expect(view.addAnnotation).toHaveBeenLastCalledWith(
      expect.objectContaining({
        id: 'p1',
        polygons: [
          {
            outer: [
              { x: 0, y: 0 },
              { x: 1, y: 0 },
              { x: 1, y: 1 },
            ],
            holes: [],
          },
        ],
      }),
    )
    edit_annotations({
      action: 'add',
      annotation: note('p2', {
        polygons: [
          {
            outer: [{ x: 0, y: 0 }, [1, 0], { x: 1, y: 1 }, [0, 1]],
            holes: [
              [
                [0.2, 0.2],
                [0.4, 0.2],
                [0.4, 0.4],
              ],
            ],
          },
        ] as unknown as Annotation['polygons'],
      }),
    })
    expect(view.addAnnotation).toHaveBeenLastCalledWith(
      expect.objectContaining({
        polygons: [
          {
            outer: [
              { x: 0, y: 0 },
              { x: 1, y: 0 },
              { x: 1, y: 1 },
              { x: 0, y: 1 },
            ],
            holes: [
              [
                { x: 0.2, y: 0.2 },
                { x: 0.4, y: 0.2 },
                { x: 0.4, y: 0.4 },
              ],
            ],
          },
        ],
      }),
    )
  })

  it('adds a text note with no polygons, laid out from its shape end', () => {
    const view = markView()
    const { edit_annotations } = markHandlers(hostOf(view))
    const at = { x: 1, y: 2 }
    edit_annotations({
      action: 'add',
      annotation: {
        ...note('t'),
        polygons: undefined,
        text: 'Hi',
        shape: { type: 'text', start: at, end: at },
      },
    })
    const added = view.annotations?.find((a) => a.id === 't')
    expect(added).toMatchObject({ id: 't', text: 'Hi' })
    expect(added?.polygons).toEqual([])
    // Codex 924-r14: given only its end, its start (which NiiVue reads) is the end.
    edit_annotations({
      action: 'add',
      annotation: {
        ...note('u'),
        polygons: undefined,
        shape: { type: 'text', end: at },
      },
    })
    expect(view.annotations?.find((a) => a.id === 'u')?.shape?.start).toEqual(
      at,
    )
  })

  it('has NiiVue place a shape given by its corners, and refuses one too small to draw', () => {
    // Outlines a shape at least 1 wide, and anchors what has no anchor.
    const placeAnnotation = mock((a: Annotation) => {
      const s = a.shape as { start: { x: number }; end: { x: number } }
      const isDrawn =
        a.polygons.length > 0 || Math.abs(s.end.x - s.start.x) >= 1
      return {
        ...a,
        polygons: isDrawn && a.polygons.length === 0 ? [[[0, 0]]] : a.polygons,
        anchorMM: a.anchorMM ?? ([9, 9, 9] as [number, number, number]),
      }
    })
    const view = markView({ placeAnnotation })
    const { edit_annotations } = markHandlers(hostOf(view))
    const shape = {
      type: 'ellipse',
      start: { x: 0, y: 0 },
      end: { x: 4, y: 2 },
    }
    const add = (id: string, extra: Record<string, unknown>) =>
      edit_annotations({
        action: 'add',
        annotation: { ...note(id), polygons: undefined, shape, ...extra },
      })
    add('e', {})
    expect(view.annotations?.find((a) => a.id === 'e')).toMatchObject({
      shape,
      polygons: [[[0, 0]]],
      anchorMM: [9, 9, 9],
    })
    expect(() =>
      add('f', { shape: { ...shape, end: { x: 0.2, y: 0 } } }),
    ).toThrow('The ellipse from start to end is too small to draw.')
    expect(() => add('g', { shape: { ...shape, width: 'wide' } })).toThrow(
      'shape.width must be a positive number of world units.',
    )
    expect(() =>
      add('g', { shape: { ...shape, width: Number.POSITIVE_INFINITY } }),
    ).toThrow('shape.width must be a positive number of world units.')
    expect(() => add('g', { slicePosition: Number.POSITIVE_INFINITY })).toThrow(
      'annotation needs at least id, sliceType, slicePosition',
    )
    expect(() => add('h', { shape: { ...shape, type: 'freehand' } })).toThrow(
      'rectangle, ellipse, circle, line, arrow with start and end',
    )
    // A NiiVue without placeAnnotation cannot add a shape by its corners.
    const { edit_annotations: older } = markHandlers(hostOf(markView()))
    expect(() =>
      older({
        action: 'add',
        annotation: { ...note('i'), polygons: undefined, shape },
      }),
    ).toThrow("This page's NiiVue cannot add an annotation.")
  })

  it('places a replaced annotation only when it moves or needs an outline', () => {
    const placeAnnotation = mock((a: Annotation) => ({
      ...a,
      anchorMM: [9, 9, 9] as [number, number, number],
    }))
    const replaceAnnotations = mock(() => {})
    const view = markView({ placeAnnotation, replaceAnnotations })
    const { edit_annotations } = markHandlers(hostOf(view))
    // Same slice, as an SR import left it (no anchor): kept where it is.
    edit_annotations({
      action: 'replace',
      ids: ['a1'],
      annotations: [{ ...note('a1'), group: 'other' }],
    })
    expect(placeAnnotation).not.toHaveBeenCalled()
    // An agent retypes 0.30000000000000004 as 0.3: not a move.
    const stored = view.annotations?.find((a) => a.id === 'a2')
    if (stored) stored.slicePosition = 0.1 + 0.2
    edit_annotations({
      action: 'replace',
      ids: ['a2'],
      annotations: [{ ...note('a2'), slicePosition: 0.3 }],
    })
    expect(placeAnnotation).not.toHaveBeenCalled()
    edit_annotations({
      action: 'replace',
      ids: ['a1'],
      annotations: [{ ...note('a1'), slicePosition: 3 }],
    })
    expect(placeAnnotation).toHaveBeenCalledTimes(1)
    expect(replaceAnnotations).toHaveBeenLastCalledWith(
      ['a1'],
      [expect.objectContaining({ slicePosition: 3, anchorMM: [9, 9, 9] })],
      false,
    )
  })

  it('moves the stale anchor of a listed shape moved in depth, and refuses a bad anchor', () => {
    // As core's placeAnnotation: a shape with an anchor is returned as is.
    const placeAnnotation = mock((a: Annotation) =>
      a.anchorMM
        ? a
        : {
            ...a,
            anchorMM: [0, 10, a.slicePosition] as [number, number, number],
          },
    )
    const replaceAnnotations = mock(() => {})
    const view = markView({ placeAnnotation, replaceAnnotations })
    const stored = view.annotations?.find((a) => a.id === 'a1')
    if (stored) stored.anchorMM = [0, 10, 0]
    const { edit_annotations } = markHandlers(hostOf(view))
    edit_annotations({
      action: 'replace',
      ids: ['a1'],
      annotations: [{ ...note('a1'), anchorMM: [0, 10, 0], slicePosition: 5 }],
    })
    // Moved along the depth axis by the slicePosition change (0.5 to 5).
    expect(replaceAnnotations).toHaveBeenLastCalledWith(
      ['a1'],
      [expect.objectContaining({ slicePosition: 5, anchorMM: [0, 10, 4.5] })],
      false,
    )
    expect(() =>
      edit_annotations({
        action: 'replace',
        ids: ['a1'],
        annotations: [{ ...note('a1'), anchorMM: 'abc', slicePosition: 5 }],
      }),
    ).toThrow('annotation anchorMM must be [x, y, z], three finite numbers.')
  })

  it('refuses a polygon with too few points, a bad point, or no slice position', () => {
    const view = markView()
    const { edit_annotations } = markHandlers(hostOf(view))
    const bad = (extra: Record<string, unknown>) => () =>
      edit_annotations({
        action: 'add',
        annotation: { ...note('x'), ...extra },
      })
    expect(
      bad({
        polygons: [
          [
            [0, 0],
            [1, 1],
          ],
        ],
      }),
    ).toThrow(
      'Each polygon needs at least three points: a list of them, or {outer, holes}.',
    )
    expect(
      bad({
        polygons: [
          [
            [0, 0],
            [1, 'a'],
            [1, 1],
          ],
        ],
      }),
    ).toThrow(
      'Each polygon point must be [x, y] or {x, y}, in mm on the slice plane.',
    )
    expect(bad({ polygons: [] })).toThrow(
      'annotation needs at least id, sliceType, slicePosition and polygons (or a shape: text with its end, or rectangle, ellipse, circle, line, arrow with start and end).',
    )
    // A text shape without an end is still refused.
    expect(bad({ polygons: [], shape: { type: 'text' } })).toThrow(
      'annotation needs at least id',
    )
    expect(bad({ slicePosition: '0.5' })).toThrow(
      'annotation needs at least id',
    )
    // Audit 981-r3: a bezier with polygons but no bounds broke rendering.
    expect(bad({ shape: { type: 'bezier', nodes: [] } })).toThrow(
      'shape needs start and end',
    )
    expect(view.addAnnotation).not.toHaveBeenCalled()
  })

  it('refuses a missing or unknown id, a bad annotation, and missing text or json', () => {
    const { edit_annotations } = markHandlers(hostOf(markView()))
    expect(() => edit_annotations({})).toThrow(
      'edit_annotations needs an action: one of add, remove, clear, select, set_text, undo, redo, load, set_style, replace.',
    )
    expect(() => edit_annotations({ action: 'remove' })).toThrow(
      "Action remove needs the annotation's id.",
    )
    expect(() => edit_annotations({ action: 'remove', id: 'zz' })).toThrow(
      'There is no annotation with the id "zz".',
    )
    expect(() => edit_annotations({ action: 'add' })).toThrow(
      'Adding needs annotation: a NiiVue VectorAnnotation as JSON.',
    )
    expect(() =>
      edit_annotations({ action: 'add', annotation: { id: 'x' } }),
    ).toThrow(
      'annotation needs at least id, sliceType, slicePosition and polygons (or a shape: text with its end, or rectangle, ellipse, circle, line, arrow with start and end).',
    )
    expect(() => edit_annotations({ action: 'set_text', id: 'a1' })).toThrow(
      'set_text needs text.',
    )
    expect(() => edit_annotations({ action: 'load', json: '  ' })).toThrow(
      'Loading needs json',
    )
  })

  it('refuses a page that cannot', () => {
    const bare = markHandlers(hostOf(baseView({ annotations: [note('a1')] })))
    expect(() =>
      bare.edit_annotations({ action: 'add', annotation: note('x') }),
    ).toThrow("This page's NiiVue cannot add an annotation.")
    expect(() =>
      bare.edit_annotations({ action: 'set_text', id: 'a1' }),
    ).toThrow("This page's NiiVue cannot set text an annotation.")
  })
})

describe('list_measurements and edit_measurements', () => {
  /** markView plus a measured angle among the plain annotations. */
  const measureView = () => {
    const view = markView()
    ;(view.annotations as Annotation[]).push(
      note('ang', { shape: { type: 'measureAngle' }, stats: { angle: 30 } }),
    )
    return view
  }

  it('builds measure lines exactly as core does on every plane', () => {
    const lines: [number[], number[], number][] = [
      [[1, 2, 3], [4, 6, 3], 0], // axial: constant z
      [[1, 2, 3], [4, 2, 7], 1], // coronal: constant y
      [[1, 2, 3], [1, 5, 7], 2], // sagittal: constant x
    ]
    for (const [start, end, sliceType] of lines) {
      const view = measureView()
      markHandlers(hostOf(view)).edit_measurements({
        action: 'add',
        start_mm: start,
        end_mm: end,
      })
      const made = (view.addAnnotation as ReturnType<typeof mock>).mock
        .calls[0]?.[0] as Annotation
      const core = measureAnnotation(
        [start, end] as never,
        sliceType,
        made.style as never,
      )
      expect({ ...made, id: '' }).toEqual({ ...core, id: '' } as never)
    }
  })

  it('adds a measureLine annotation on the flattest plane, removes by id, and clears by kind', () => {
    const view = measureView()
    const { edit_measurements, list_measurements } = markHandlers(hostOf(view))
    const added = edit_measurements({
      action: 'add',
      start_mm: [1, 2, 3],
      end_mm: [1, 5, 7],
    }) as { id: string; measurements: Record<string, unknown>[] }
    // Constant x: sagittal, through x = 1, 5 mm long in (y, z).
    expect(view.addAnnotation).toHaveBeenCalledWith(
      expect.objectContaining({
        sliceType: 2,
        slicePosition: 1,
        shape: expect.objectContaining({
          type: 'measureLine',
          start: { x: 2, y: 3 },
          end: { x: 5, y: 7 },
        }),
      }),
      true,
    )
    // Exactly as core's builder makes one (nv-mcp's browser side imports no
    // NiiVue, so it keeps its own copy; this keeps the two in step).
    const made = (view.addAnnotation as ReturnType<typeof mock>).mock
      .calls[0]?.[0] as Annotation
    const core = measureAnnotation(
      [
        [1, 2, 3],
        [1, 5, 7],
      ],
      2,
      made.style as never,
    )
    expect({ ...made, id: '' }).toEqual({ ...core, id: '' } as never)
    expect(added.measurements).toEqual([
      {
        id: 'ang',
        type: 'measureAngle',
        slice: 'axial',
        slicePosition: 0.5,
        angle: 30,
      },
      {
        id: added.id,
        type: 'measureLine',
        slice: 'sagittal',
        slicePosition: 1,
        length: 5,
      },
    ])
    expect(() => edit_measurements({ action: 'remove', ids: ['a1'] })).toThrow(
      'There is no measurement with the id "a1".',
    )
    // Ends in no common slice are refused, not projected (that shortens it).
    expect(() =>
      edit_measurements({
        action: 'add',
        start_mm: [0, 0, 0],
        end_mm: [3, 4, 5],
      }),
    ).toThrow('must lie in one axial, coronal or sagittal slice')
    edit_measurements({ action: 'clear_angles' })
    expect(view.removeAnnotations).toHaveBeenLastCalledWith(['ang'], true)
    edit_measurements({ action: 'remove', ids: [added.id] })
    expect(list_measurements({})).toEqual({ measurements: [], unit: 'mm' })
    // The plain annotations are untouched.
    expect(view.annotations?.map((a) => a.id)).toEqual(['a1', 'a2'])
  })

  it('refuses a page that cannot', () => {
    const { edit_measurements } = markHandlers(
      hostOf(baseView({ annotations: [] })),
    )
    expect(() =>
      edit_measurements({
        action: 'add',
        start_mm: [0, 0, 0],
        end_mm: [1, 0, 0],
      }),
    ).toThrow("This page's NiiVue cannot add measurements.")
  })
})

describe('set_boxes', () => {
  /** A view whose box properties keep what they are given, as NiiVue's do. */
  const boxView = () => baseView({ focusBox: null, lodBoxes: null })

  it('outlines a focus box and a set, with NiiVue defaults filled in', () => {
    const view = boxView()
    const { set_boxes } = markHandlers(hostOf(view))
    expect(
      set_boxes({
        focus: { min: [-10, -10, -10], max: [10, 10, 10] },
        boxes: [
          { min: [0, 0, 0], max: [1, 1, 1], color: [1, 0, 0], thickness: 1 },
          { min: [1, 0, 0], max: [2, 1, 1] },
        ],
      }),
    ).toEqual({
      focus: {
        min: [-10, -10, -10],
        max: [10, 10, 10],
        color: [1, 0.83, 0.28, 1],
        thickness: 2,
      },
      boxes: 2,
      unit: 'mm',
    })
    expect(view.lodBoxes?.[0].color).toEqual([1, 0, 0, 1])
    expect(view.drawScene).toHaveBeenCalled()
  })

  it('takes either down with null, leaving the other', () => {
    const view = boxView()
    const { set_boxes } = markHandlers(hostOf(view))
    const box = { min: [0, 0, 0], max: [1, 1, 1] }
    set_boxes({ focus: box, boxes: [box] })
    expect(set_boxes({ focus: null })).toMatchObject({ focus: null, boxes: 1 })
    expect(set_boxes({ boxes: [] })).toEqual({
      focus: null,
      boxes: 0,
      unit: 'mm',
    })
    expect(view.lodBoxes).toBeNull()
  })

  it('refuses a bad box, leaving the render as it was', () => {
    const view = boxView()
    const { set_boxes } = markHandlers(hostOf(view))
    const good = { min: [0, 0, 0], max: [1, 1, 1] }
    expect(() => set_boxes({})).toThrow('needs focus, boxes, or both')
    expect(() =>
      set_boxes({
        focus: good,
        boxes: [good, { min: [0, 0, 0], max: [1, 0, 1] }],
      }),
    ).toThrow('boxes[1]: each of min must be below max')
    expect(() => set_boxes({ focus: { ...good, color: [2, 0, 0] } })).toThrow(
      'color must be',
    )
    expect(() => set_boxes({ focus: { ...good, thickness: 0 } })).toThrow(
      'thickness must be above 0',
    )
    expect(() => set_boxes({ boxes: good })).toThrow('list of boxes')
    expect(view.focusBox).toBeNull()
    expect(view.lodBoxes).toBeNull()
    expect(() =>
      markHandlers(hostOf(baseView())).set_boxes({ focus: good }),
    ).toThrow('cannot outline boxes')
  })
})

describe('set_plane_outlines', () => {
  const square: [number, number, number][] = [
    [0, 0, 0],
    [1, 0, 0],
    [1, 1, 0],
    [0, 1, 0],
  ]

  it('outlines rectangles and takes them down with null', () => {
    const view = baseView({ planeOutlines: [] })
    const { set_plane_outlines } = markHandlers(hostOf(view))
    expect(
      set_plane_outlines({
        outlines: [
          {
            corners: square,
            color: [0, 1, 1],
            width: 3,
            is_slice_visible: false,
          },
        ],
      }),
    ).toEqual({ outlines: 1 })
    expect(view.planeOutlines).toEqual([
      {
        cornersMM: square,
        color: [0, 1, 1, 1],
        width: 3,
        isSliceVisible: false,
      },
    ])
    expect(set_plane_outlines({ outlines: null })).toEqual({ outlines: 0 })
  })

  it('refuses a bad rectangle, leaving the scene as it was', () => {
    const view = baseView({ planeOutlines: [] })
    const { set_plane_outlines } = markHandlers(hostOf(view))
    expect(() =>
      set_plane_outlines({ outlines: [{ corners: square.slice(0, 2) }] }),
    ).toThrow('three or more [x, y, z] points')
    expect(() =>
      set_plane_outlines({
        outlines: [{ corners: [...square.slice(0, 3), [0, 'a', 0]] }],
      }),
    ).toThrow('outlines[0].corners[3]')
    expect(() =>
      set_plane_outlines({ outlines: [{ corners: square, width: 0 }] }),
    ).toThrow('width must be above 0')
    expect(view.planeOutlines).toEqual([])
    expect(() =>
      markHandlers(hostOf(baseView())).set_plane_outlines({ outlines: [] }),
    ).toThrow('cannot outline rectangles')
  })
})

describe('list_slide_annotations and edit_slide_annotations', () => {
  const slideHost = () => {
    const store = new NVSlideAnnotations(() => [0.5, 0.5])
    return {
      store,
      handlers: markHandlers({
        ...hostOf(baseView()),
        slideAnnotations: store,
      }),
    }
  }

  it('adds, labels, lists and removes on the real NVSlideAnnotations', () => {
    const { store, handlers } = slideHost()
    const added = handlers.edit_slide_annotations({
      action: 'add',
      tool: 'rectangle',
      points: [
        [0, 0],
        [10, 20],
      ],
      label: 'tumour',
    }) as { annotation: { id: string; stats: { area: number } }; count: number }
    expect(added.count).toBe(1)
    expect(added.annotation.stats.area).toBeCloseTo(50)
    const { id } = added.annotation
    handlers.edit_slide_annotations({
      action: 'set_label',
      id,
      label: 'margin',
    })
    expect(store.get(id)?.label).toBe('margin')
    expect(handlers.list_slide_annotations({ points: true })).toEqual({
      annotations: [
        {
          id,
          tool: 'rectangle',
          label: 'margin',
          stats: store.list()[0]?.stats,
          points: [
            [0, 0],
            [10, 20],
          ],
        },
      ],
    })
    expect(handlers.edit_slide_annotations({ action: 'remove', id })).toEqual({
      count: 0,
    })
  })

  it('clears them all', () => {
    const { handlers } = slideHost()
    handlers.edit_slide_annotations({
      action: 'add',
      tool: 'point',
      points: [[1, 2]],
    })
    handlers.edit_slide_annotations({
      action: 'add',
      tool: 'point',
      points: [[3, 4]],
    })
    expect(handlers.edit_slide_annotations({ action: 'clear' })).toEqual({
      count: 0,
    })
  })

  it('refuses in words', () => {
    const { handlers } = slideHost()
    const edit = handlers.edit_slide_annotations
    expect(() =>
      edit({
        action: 'add',
        tool: 'polygon',
        points: [
          [0, 0],
          [1, 1],
        ],
      }),
    ).toThrow('Wrong number of points for a polygon.')
    expect(() =>
      edit({ action: 'add', tool: 'line', points: [[0, Number.NaN]] }),
    ).toThrow('points must be a list of [x, y] in slide base pixels.')
    expect(() => edit({ action: 'add', points: [[0, 0]] })).toThrow(
      'Adding needs tool',
    )
    expect(() => edit({ action: 'remove', id: 'nope' })).toThrow(
      'There is no slide annotation with the id "nope".',
    )
    expect(() => edit({ action: 'set_label', id: 'nope' })).toThrow(
      'set_label needs label.',
    )
    expect(() =>
      markHandlers(hostOf(baseView())).list_slide_annotations({}),
    ).toThrow('This page has no slide annotations.')
  })
})

describe('anchorMM', () => {
  it('lets an agent move a listed shape by its slicePosition', () => {
    const nv = new NiiVue({ backend: 'webgl2' })
    nv.drawScene = () => {}
    const { edit_annotations, edit_measurements, list_annotations } =
      markHandlers(hostOf(nv as unknown as View))
    // A core-drawn shape stores its anchor, as edit_measurements add does.
    edit_annotations({
      action: 'add',
      annotation: note('r', { slicePosition: 0, anchorMM: [0, 0, 0] }),
    })
    edit_measurements({ action: 'add', start_mm: [0, 0, 0], end_mm: [5, 0, 0] })
    const { annotations: listed } = list_annotations({ polygons: true }) as {
      annotations: Annotation[]
    }
    edit_annotations({
      action: 'replace',
      ids: listed.map((a) => a.id),
      annotations: listed.map((a) => ({ ...a, slicePosition: 20 })),
    })
    // The anchor moves 20 along its slice's depth axis.
    for (const a of nv.annotations)
      expect(
        a.anchorMM?.map((v, i) => (i === 2 - a.sliceType ? v - 20 : v)),
      ).toEqual([0, 0, 0])
  })

  it('keeps a stored anchor when a replace leaves the slice alone', () => {
    const nv = new NiiVue({ backend: 'webgl2' })
    nv.drawScene = () => {}
    const { edit_annotations, list_annotations } = markHandlers(
      hostOf(nv as unknown as View),
    )
    // An ellipse drawn from a click at the origin on a tilted slice: its
    // outline's first point at slicePosition lies off that plane.
    const [start, end] = [
      { x: 0, y: 0 },
      { x: 15, y: 20 },
    ]
    edit_annotations({
      action: 'add',
      annotation: note('e', {
        slicePosition: 0.1 + 0.2,
        anchorMM: [0, 0, 0],
        polygons: generateShape('ellipse', start, end, 1),
        shape: { type: 'ellipse', start, end },
      }),
    })
    const { annotations: listed } = list_annotations({ polygons: true }) as {
      annotations: Annotation[]
    }
    edit_annotations({
      action: 'replace',
      ids: ['e'],
      // An agent retypes 0.30000000000000004 as 0.3.
      annotations: listed.map((a) => ({ ...a, label: 2, slicePosition: 0.3 })),
    })
    expect(nv.annotations[0]).toMatchObject({ label: 2, anchorMM: [0, 0, 0] })
  })

  it('keeps the anchor of a listed shape copied under a new id', () => {
    const nv = new NiiVue({ backend: 'webgl2' })
    nv.drawScene = () => {}
    const { edit_annotations, list_annotations } = markHandlers(
      hostOf(nv as unknown as View),
    )
    // On a tilted slice the outline's first point at slicePosition lies off
    // the plane, so the copy must not re-derive its anchor from it.
    edit_annotations({
      action: 'add',
      annotation: note('a', { slicePosition: 0, anchorMM: [0, 0, 0] }),
    })
    const { annotations: listed } = list_annotations({ polygons: true }) as {
      annotations: Annotation[]
    }
    edit_annotations({ action: 'add', annotation: { ...listed[0], id: 'b' } })
    expect(nv.annotations[1]).toMatchObject({ id: 'b', anchorMM: [0, 0, 0] })
  })

  it('moves the anchor of a shape renamed and moved in one replace', () => {
    const nv = new NiiVue({ backend: 'webgl2' })
    nv.drawScene = () => {}
    const { edit_annotations, list_annotations } = markHandlers(
      hostOf(nv as unknown as View),
    )
    edit_annotations({
      action: 'add',
      annotation: note('a', { slicePosition: 0, anchorMM: [0, 0, 0] }),
    })
    const { annotations: listed } = list_annotations({ polygons: true }) as {
      annotations: Annotation[]
    }
    edit_annotations({
      action: 'replace',
      ids: ['a'],
      annotations: [{ ...listed[0], id: 'b', slicePosition: 20 }],
    })
    expect(nv.annotations.map((a) => [a.id, a.anchorMM])).toEqual([
      ['b', [0, 0, 20]],
    ])
  })

  const badAnchors = ['abc', [1, 2], { x: 0, y: 0, z: 0 }, [0, 0, Number.NaN]]
  const badAnchorError =
    'annotation anchorMM must be [x, y, z], three finite numbers.'
  const anchored = () => {
    const nv = new NiiVue({ backend: 'webgl2' })
    nv.drawScene = () => {}
    const { edit_annotations } = markHandlers(hostOf(nv as unknown as View))
    edit_annotations({
      action: 'add',
      annotation: note('a', { slicePosition: 0, anchorMM: [0, 0, 0] }),
    })
    return { nv, edit_annotations }
  }

  it('rejects a bad anchorMM on a moving replace', () => {
    const { nv, edit_annotations } = anchored()
    for (const anchorMM of badAnchors)
      expect(() =>
        edit_annotations({
          action: 'replace',
          ids: ['a'],
          annotations: [
            note('a', {
              slicePosition: 20,
              anchorMM: anchorMM as [number, number, number],
            }),
          ],
        }),
      ).toThrow(badAnchorError)
    expect(nv.annotations[0]).toMatchObject({ slicePosition: 0 })
  })

  it('rejects a bad anchorMM on add', () => {
    const { nv, edit_annotations } = anchored()
    for (const anchorMM of badAnchors)
      expect(() =>
        edit_annotations({
          action: 'add',
          annotation: note('b', {
            slicePosition: 0,
            anchorMM: anchorMM as [number, number, number],
          }),
        }),
      ).toThrow(badAnchorError)
    expect(nv.annotations.map((a) => a.id)).toEqual(['a'])
  })
})
