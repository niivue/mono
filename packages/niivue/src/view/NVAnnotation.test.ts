import { describe, expect, test } from 'bun:test'
import type { LineData, UIKitFontMetrics, UIKitTextItem } from '@niivue/uikit'
import { mat4 } from 'gl-matrix'
import { generateShape } from '@/annotation/shapes'
import { SLICE_TYPE } from '@/NVConstants'
import type NVModel from '@/NVModel'
import type { AnnotationPoint, VectorAnnotation } from '@/NVTypes'
import {
  buildAnnotationRenderData,
  projectAnnotationScreenShapes,
} from './NVAnnotation'
import { emptyBatch, type GlyphBatch } from './NVFont'
import type { SliceTile } from './NVSliceLayout'

const square = (x: number, y: number, size: number): AnnotationPoint[] => [
  { x, y },
  { x: x + size, y },
  { x: x + size, y: y + size },
  { x, y: y + size },
]

describe('projectAnnotationScreenShapes', () => {
  test('projects every piece of an eraser-split ROI', () => {
    const annotation: VectorAnnotation = {
      id: 'a',
      label: 1,
      group: 'g',
      sliceType: SLICE_TYPE.AXIAL,
      slicePosition: 0,
      polygons: [
        { outer: square(0, 0, 4), holes: [square(1, 1, 2)] },
        { outer: square(10, 10, 3), holes: [] },
      ],
      style: {
        fillColor: [1, 0, 0, 1],
        strokeColor: [1, 0, 0, 1],
        strokeWidth: 1,
      },
    }
    const model = {
      ui: { isAnnotationDrawn: false },
      annotations: [annotation],
      _persistedAnnotationScreenShapes: [],
      getVolumes: () => [],
    } as unknown as NVModel
    const tile = {
      axCorSag: SLICE_TYPE.AXIAL,
      mvpMatrix: mat4.create(),
      planeNormal: [0, 0, 1],
      planePoint: [0, 0, 0],
      leftTopWidthHeight: [0, 0, 100, 100],
    } as unknown as SliceTile
    projectAnnotationScreenShapes(model, [tile])
    const [shape] = model._persistedAnnotationScreenShapes
    expect(shape?.polygons).toHaveLength(2)
    expect(shape?.polygons[0]?.holes).toHaveLength(1)
    expect(shape?.polygons[1]?.outer).toHaveLength(4)
    expect(shape?.outer).toBe(shape?.polygons[0]?.outer)
  })

  test('gives one shape per tile showing the annotation (#116)', () => {
    const annotation: VectorAnnotation = {
      id: 'a',
      label: 1,
      group: 'g',
      sliceType: SLICE_TYPE.AXIAL,
      slicePosition: 0,
      polygons: [{ outer: square(0, 0, 4), holes: [] }],
      style: {
        fillColor: [1, 0, 0, 1],
        strokeColor: [1, 0, 0, 1],
        strokeWidth: 1,
      },
    }
    const model = {
      ui: { isAnnotationDrawn: false },
      annotations: [annotation],
      _persistedAnnotationScreenShapes: [],
      getVolumes: () => [],
    } as unknown as NVModel
    // A mosaic with the same axial plane twice, side by side.
    const tile = (left: number) =>
      ({
        axCorSag: SLICE_TYPE.AXIAL,
        mvpMatrix: mat4.create(),
        planeNormal: [0, 0, 1],
        planePoint: [0, 0, 0],
        leftTopWidthHeight: [left, 0, 100, 100],
      }) as unknown as SliceTile
    projectAnnotationScreenShapes(model, [tile(0), tile(100)])
    const shapes = model._persistedAnnotationScreenShapes
    expect(shapes.map((s) => [s.id, s.tileIndex])).toEqual([
      ['a', 0],
      ['a', 1],
    ])
    // Each copy is projected into its own tile.
    expect(shapes[1]?.outer[0]?.x).toBe((shapes[0]?.outer[0]?.x ?? 0) + 100)
  })
})

describe('annotation label anchors', () => {
  const ann = (
    id: string,
    type: 'measureLine' | 'arrow' | 'rectangle' | 'text',
    extra: Partial<VectorAnnotation>,
  ): VectorAnnotation => ({
    id,
    label: 1,
    group: 'g',
    sliceType: SLICE_TYPE.AXIAL,
    slicePosition: 0,
    polygons: [{ outer: square(2, 3, 4), holes: [] }],
    shape: { type, start: { x: 2, y: 3 }, end: { x: 6, y: 7 } },
    style: {
      fillColor: [1, 0, 0, 1],
      strokeColor: [0, 1, 0, 1],
      strokeWidth: 1,
    },
    ...extra,
  })
  const stats = { area: 16, min: 0, mean: 1, max: 2, stdDev: 0.5 }
  const model = {
    ui: { isAnnotationDrawn: true },
    annotation: { isEnabled: false },
    annotations: [
      ann('m', 'measureLine', { text: 'hi', stats: { ...stats, length: 5 } }),
      ann('a', 'arrow', { text: 'tail' }),
      ann('r', 'rectangle', { stats }),
      ann('f', 'rectangle', { shape: undefined, text: 'free' }),
    ],
    _persistedAnnotationScreenShapes: [],
    annotationIsHidden: null,
    annotationCalibration: null,
    getVolumes: () => [],
  } as unknown as NVModel
  const mvp = mat4.fromScaling(mat4.create(), [0.1, -0.05, 1])
  const tile = {
    axCorSag: SLICE_TYPE.AXIAL,
    mvpMatrix: mvp,
    planeNormal: [0, 0, 1],
    planePoint: [0, 0, 0],
    leftTopWidthHeight: [10, 20, 200, 100],
  } as unknown as SliceTile

  const draw = () => {
    const texts: {
      str: string
      x: number
      y: number
      outline?: number
      scale?: number
    }[] = []
    const buildText = (str: string, x: number, y: number, scale: number) => {
      texts.push({ str, x, y, scale })
      return { count: 1 } as GlyphBatch
    }
    const buildTextItems = (items: readonly UIKitTextItem[]) => {
      for (const t of items)
        texts.push({ str: t.str, x: t.x, y: t.y, outline: t.outlineWidthPx })
      return emptyBatch()
    }
    projectAnnotationScreenShapes(model, [tile])
    buildAnnotationRenderData(
      model,
      [tile],
      () => ({}) as LineData,
      {
        fontPx: 24,
        buildText,
        buildTextItems,
        // Half an em per character of the longest line.
        measureText: (str: string, _scale: number, px = 24) =>
          Math.max(...str.split('\n').map((l) => l.length)) * px * 0.5,
      },
      1,
    )
    return texts
  }

  test('a measured line is a ruler; a closed shape labels below its box', () => {
    const texts = draw().map((t) => t.str)
    // The ruler prints the length; the shape's own label is its text alone.
    expect(texts).toContain('5.00 mm')
    expect(texts).toContain('hi')
    expect(texts).not.toContain('hi\n5.0 mm')
    const rect = model._persistedAnnotationScreenShapes.find(
      (s) => s.id === 'r',
    )
    const bottom = Math.max(...(rect?.outer.map((p) => p.y) ?? []))
    // Freehand has no shape box but labels below its outline too, where
    // annotationScreenShapes reports it.
    const free = draw().find((t) => t.str === 'free')
    expect(free?.y).toBeGreaterThan(bottom)
    const exposed = model._persistedAnnotationScreenShapes.find(
      (s) => s.id === 'f',
    )?.label
    expect(free?.y).toBe(exposed?.y)
    // Three boxed lines (16.8 px each, 0.3 padding) overflow the tile (y 120):
    // lifted to end at its bottom, not spilt onto the tile below.
    const label = draw().find((t) => t.str.startsWith('Area:'))
    expect(label?.y).toBeCloseTo(120 - (3 * 1.2 + 0.3) * 16.8)
  })

  const drawAlong = (rulerFontSize = 0) => {
    model.ui.rulerLabelStyle = 'along'
    model.ui.rulerFontSize = rulerFontSize
    try {
      return draw().filter((t) => t.outline === 2)
    } finally {
      model.ui.rulerLabelStyle = 'boxed'
      model.ui.rulerFontSize = 0
    }
  }

  test("rulerLabelStyle 'along' outlines a shape's label, one line per row", () => {
    const rows = drawAlong()
    expect(rows.map((t) => t.str)).toContain('tail')
    const i = rows.findIndex((t) => t.str.startsWith('Area:'))
    expect(i).toBeGreaterThanOrEqual(0)
    expect(rows[i + 1]?.y).toBeGreaterThan(rows[i]?.y ?? Infinity)
  })

  test("'along' keeps an open shape's line breaks and sizes by rulerFontSize", () => {
    const arrow = model.annotations[1] as VectorAnnotation
    arrow.text = 'one\ntwo'
    try {
      const [one, two] = [drawAlong(), drawAlong(28)].map((rows) => {
        const a = rows.find((t) => t.str === 'one')
        const b = rows.find((t) => t.str === 'two')
        return (b?.y ?? 0) - (a?.y ?? 0)
      })
      // 1.3 em leading: the UI font (24 px here) by default, rulerFontSize when set.
      expect(one).toBeCloseTo(1.3 * 24)
      expect(two).toBeCloseTo(1.3 * 28)
    } finally {
      arrow.text = 'tail'
    }
  })

  test('a text box is drawn and picked as one uikit label, a placeholder when empty', () => {
    // An emptied box still shows the placeholder; a half-faded stroke fades the label.
    const text = ann('t', 'text', {
      text: '',
      shape: { type: 'text', start: { x: 2, y: 3 }, end: { x: 2, y: 3 } },
      style: {
        fillColor: [0, 0, 0, 0],
        strokeColor: [0, 1, 0, 0.5],
        strokeWidth: 1,
      },
    })
    model.annotations.push(text)
    // Every glyph of 'Text' (and the space) advances half an em.
    const glyph = { plane: [0, 0, 1, 1], uv: [0, 0, 1, 1], xadv: 0.5 } as const
    const metrics: UIKitFontMetrics = {
      distanceRange: 4,
      size: 32,
      textureSize: [64, 64],
      glyphs: new Map([...'Text '].map((c) => [c, glyph])),
    }
    const drawn: UIKitTextItem[] = []
    const font = {
      fontPx: 24,
      metrics,
      measureText: () => 0,
      buildText: () => emptyBatch(),
      buildTextItems: (items: readonly UIKitTextItem[]) => {
        drawn.push(...items)
        return { ...emptyBatch(), count: items.length }
      },
    }
    const width = () => {
      projectAnnotationScreenShapes(model, [tile], font, 1)
      const xs =
        model._persistedAnnotationScreenShapes
          .find((s) => s.id === 't')
          ?.outer.map((p) => p.x) ?? []
      return Math.max(...xs) - Math.min(...xs)
    }
    try {
      // Boxed: 0.7 of the UI font, 2 em of text plus 0.3 em padding each side.
      const em = 0.7 * 24
      expect(width()).toBeCloseTo(2.6 * em)
      // No polygons and no stored anchor (as MCP may add it): anchored by its end.
      text.polygons = []
      expect(width()).toBeCloseTo(2.6 * em)
      // Only glyphs the atlas lacks, or a space (which draws nothing even when
      // the atlas has it): the placeholder, not an empty box.
      text.text = ' \u6c49'
      expect(width()).toBeCloseTo(2.6 * em)
      text.text = ''
      const data = buildAnnotationRenderData(
        model,
        [tile],
        () => ({}) as LineData,
        font,
        1,
      )
      expect(drawn.find((t) => t.str === 'Text')?.color?.[3]).toBe(0.5)
      expect(data?.labels.map((b) => b.backColor[3])).toContain(0.25)
      text.textScale = 2
      expect(width()).toBeCloseTo(5.2 * em)
      // Too wide for the tile's right edge (x 210): shifted back inside it.
      text.textScale = 3
      projectAnnotationScreenShapes(model, [tile], font, 1)
      const box = () =>
        model._persistedAnnotationScreenShapes.find((s) => s.id === 't')
      expect(Math.max(...(box()?.outer.map((p) => p.x) ?? []))).toBeCloseTo(210)
      // Larger than the 200 x 100 tile: shrunk to fit inside it.
      text.textScale = 30
      projectAnnotationScreenShapes(model, [tile], font, 1)
      const xs = box()?.outer.map((p) => p.x) ?? []
      const ys = box()?.outer.map((p) => p.y) ?? []
      expect(Math.min(...xs)).toBeGreaterThanOrEqual(10 - 1e-6)
      expect(Math.max(...xs)).toBeLessThanOrEqual(210 + 1e-6)
      expect(Math.min(...ys)).toBeGreaterThanOrEqual(20 - 1e-6)
      expect(Math.max(...ys)).toBeLessThanOrEqual(120 + 1e-6)
      text.textScale = 1
      // Panned out of the tile: no box to draw or pick.
      text.shape = {
        type: 'text',
        start: { x: 50, y: 3 },
        end: { x: 50, y: 3 },
      }
      projectAnnotationScreenShapes(model, [tile], font, 1)
      expect(box()).toBeUndefined()
      // ... and, when selected, no handles.
      const lines = () => {
        let n = 0
        buildAnnotationRenderData(
          model,
          [tile],
          () => {
            n++
            return {} as LineData
          },
          font,
          1,
        )
        return n
      }
      const unselected = lines()
      model._annotationSelection = {
        annotationId: 't',
        controlPoints: [{ x: 50, y: 3 }],
      } as NVModel['_annotationSelection']
      expect(lines()).toBe(unselected)
    } finally {
      model._annotationSelection = null
      model.annotations.pop()
    }
  })

  test('calibration scales label lengths by s and areas by s²', () => {
    model.annotationCalibration = {
      scale: 2,
      lengthUnit: 'mm User',
      areaUnit: 'mm² User',
    }
    const texts = draw().map((t) => t.str)
    model.annotationCalibration = null
    expect(texts).toContain('10.0 mm User')
    expect(texts.some((t) => t.startsWith('Area: 64.0 mm² User'))).toBe(true)
  })

  test('a hidden shape is neither drawn nor projected', () => {
    model.annotationIsHidden = (a) => a.id === 'r'
    const texts = draw().map((t) => t.str)
    model.annotationIsHidden = null
    expect(model._persistedAnnotationScreenShapes.map((s) => s.id)).toEqual([
      'm',
      'a',
      'f',
    ])
    expect(texts.some((t) => t.startsWith('Area:'))).toBe(false)
  })

  // Review of #919: an anchored (bidirectional) label is fitted inside its
  // tile while an axis shows there, and not drawn once both are panned out.
  test('an anchored label stays in its tile, or is culled with its shape', () => {
    const bidi = (id: string, x: number, length: number): VectorAnnotation => ({
      ...ann(id, 'rectangle', { stats: { ...stats, length, shortLength: 2 } }),
      shape: {
        type: 'bidirectional',
        start: { x: x - 5, y: 0 },
        end: { x, y: 0 },
        start2: { x, y: -2 },
        end2: { x, y: 2 },
      },
    })
    const saved = model.annotations
    // mm x is screen 110 + 10x: x = 9.9 is the tile's right edge, 60 is far past it.
    model.annotations = [
      bidi('near', 9.9, 9),
      bidi('far', 60, 11),
      ann('gone', 'rectangle', {
        shape: undefined,
        text: 'gone',
        polygons: [{ outer: square(60, 0, 2), holes: [] }],
      }),
      // An erased ROI's pieces flank the tile, none in it.
      ann('split', 'rectangle', {
        shape: undefined,
        text: 'split',
        polygons: [
          { outer: square(-60, 0, 2), holes: [] },
          { outer: square(60, 0, 2), holes: [] },
        ],
      }),
      // Screen y is 70 + 2.5y. A diamond past the tile's top-left corner
      // (screen 10, 20): its box overlaps the tile, the diamond does not.
      ann('corner', 'rectangle', {
        shape: undefined,
        text: 'corner',
        polygons: [
          {
            outer: [
              { x: -9, y: -36 },
              { x: -14, y: -16 },
              { x: -19, y: -36 },
              { x: -14, y: -56 },
            ],
            holes: [],
          },
        ],
      }),
      // 40 characters at 16.8 px are 336 px: shrunk into the 200 px tile.
      ann('wide', 'rectangle', {
        shape: undefined,
        text: 'w'.repeat(40),
        polygons: [{ outer: square(0, 0, 2), holes: [] }],
      }),
    ]
    try {
      const texts = draw()
      const near = texts.find((t) => t.str.startsWith('L: 9.0'))
      expect(near).toBeDefined()
      expect(near?.x).toBeLessThanOrEqual(210)
      expect(texts.some((t) => t.str.startsWith('L: 11.0'))).toBe(false)
      // A closed shape's label is culled with its outline too.
      expect(texts.some((t) => t.str === 'gone')).toBe(false)
      expect(texts.some((t) => t.str === 'split')).toBe(false)
      expect(texts.some((t) => t.str === 'corner')).toBe(false)
      const wide = texts.find((t) => t.str === 'w'.repeat(40))
      expect(wide?.scale).toBeCloseTo((0.7 * 200) / (336 + 2 * 0.3 * 16.8))
    } finally {
      model.annotations = saved
    }
  })

  test('a hidden selected shape draws no handles', () => {
    const handles = () => {
      const lines: LineData[] = []
      buildAnnotationRenderData(
        model,
        [tile],
        (..._args) => {
          const line = {} as LineData
          lines.push(line)
          return line
        },
        undefined,
        1,
      )
      return lines.length
    }
    const shown = handles()
    model._annotationSelection = {
      annotationId: 'r',
      controlPoints: [{ x: 2, y: 3 }],
    } as NVModel['_annotationSelection']
    const selected = handles()
    model.annotationIsHidden = (a) => a.id === 'r'
    const hidden = handles()
    model.annotationIsHidden = null
    model._annotationSelection = null
    expect(selected).toBeGreaterThan(shown)
    expect(hidden).toBe(shown)
  })
})

describe('annotation stats labels', () => {
  test('use the base volume unit (um length and area)', () => {
    const style = {
      fillColor: [1, 0, 0, 1],
      strokeColor: [1, 0, 0, 1],
      strokeWidth: 1,
    }
    const base = {
      label: 1,
      group: 'g',
      sliceType: SLICE_TYPE.AXIAL,
      slicePosition: 0,
      polygons: [{ outer: square(0, 0, 4), holes: [] }],
      style,
    }
    const stats = { area: 16, min: 0, mean: 1, max: 2, stdDev: 0.5 }
    const model = {
      ui: { isAnnotationDrawn: false },
      annotations: [
        {
          ...base,
          id: 'r',
          shape: {
            type: 'rectangle',
            start: { x: 0, y: 0 },
            end: { x: 4, y: 4 },
          },
          stats,
        },
        {
          ...base,
          id: 'b',
          shape: {
            type: 'bidirectional',
            start: { x: 0, y: 0 },
            end: { x: 4, y: 4 },
          },
          stats: { ...stats, length: 5, shortLength: 2 },
        },
        {
          ...base,
          id: 'm',
          shape: {
            type: 'measureLine',
            start: { x: 0, y: 0 },
            end: { x: 4, y: 4 },
          },
          stats: { ...stats, length: 7 },
        },
        ...[65535, 0.043219].map((value, i) => ({
          ...base,
          id: `p${i}`,
          shape: {
            type: 'measurePoint',
            start: { x: 2, y: 2 },
            end: { x: 2, y: 2 },
          },
          stats: { value },
        })),
      ],
      _persistedAnnotationScreenShapes: [],
      getVolumes: () => [{ hdr: { xyzt_units: 3 | 8 } }],
    } as unknown as NVModel
    const tile = {
      axCorSag: SLICE_TYPE.AXIAL,
      mvpMatrix: mat4.create(),
      planeNormal: [0, 0, 1],
      planePoint: [0, 0, 0],
      leftTopWidthHeight: [0, 0, 100, 100],
    } as unknown as SliceTile
    projectAnnotationScreenShapes(model, [tile])
    const [rect, bidi, line, probeInt, probeFrac] =
      model._persistedAnnotationScreenShapes
    // Probe: integers exact, fractions to 4 significant digits.
    expect(probeInt?.label?.lines).toEqual(['65535'])
    expect(probeFrac?.label?.lines).toEqual(['0.04322'])
    expect(rect?.label?.lines[0]).toBe('Area: 16.0 µm²')
    expect(bidi?.label?.lines.slice(0, 2)).toEqual(['L: 5.0 µm', 'W: 2.0 µm'])
    // External overlays (uikit ruler) label the measured line from these.
    expect(line?.length).toBe(7)
    expect(line?.unit).toBe('µm')
  })
})

// Codex 924-r14: a text note with no anchorMM is placed by its end, not the
// rim of its dot, which lies off an oblique plane through the end.
test('a text note without anchorMM shows on an oblique slice through its end', () => {
  const at = { x: 0, y: 0 }
  const note: VectorAnnotation = {
    id: 't',
    label: 1,
    group: 'g',
    sliceType: SLICE_TYPE.AXIAL,
    slicePosition: 0,
    polygons: generateShape('text', at, at, 2),
    shape: { type: 'text', start: at, end: at },
    text: 'Te',
    style: {
      fillColor: [1, 0, 0, 1],
      strokeColor: [0, 1, 0, 1],
      strokeWidth: 2,
    },
  }
  const model = {
    ui: { isAnnotationDrawn: false },
    annotation: { isEnabled: false },
    annotations: [note],
    _persistedAnnotationScreenShapes: [],
    annotationIsHidden: null,
    getVolumes: () => [],
  } as unknown as NVModel
  const metrics = {
    distanceRange: 4,
    size: 32,
    textureSize: [64, 64],
    glyphs: new Map(
      [...'Te'].map((c) => [
        c,
        { plane: [0, 0, 1, 1], uv: [0, 0, 1, 1], xadv: 0.5 },
      ]),
    ),
  } as unknown as UIKitFontMetrics
  const tile = {
    axCorSag: SLICE_TYPE.AXIAL,
    mvpMatrix: mat4.create(),
    planeNormal: [Math.SQRT1_2, 0, Math.SQRT1_2],
    planePoint: [0, 0, 0],
    leftTopWidthHeight: [0, 0, 100, 100],
  } as unknown as SliceTile
  projectAnnotationScreenShapes(model, [tile], { fontPx: 24, metrics }, 1)
  expect(model._persistedAnnotationScreenShapes.map((s) => s.id)).toEqual(['t'])
})
