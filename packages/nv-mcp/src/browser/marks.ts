/**
 * What is drawn over the scene by hand: the voxel drawing, the vector
 * annotations, and the distance measurements. Each has a listing tool
 * and an editing tool that takes an `action`, so the schema stays one
 * per kind rather than one per verb.
 */

import { MAX_BOXES, MAX_PLANE_OUTLINES } from '../limits'
import { PEN_SHAPES } from '../settings'
import { nameFor, SLICE_TYPES, SLIDE_ANNOTATION_TOOLS } from '../views'
import {
  choice,
  color,
  flag,
  integer,
  mapped,
  number,
  type Params,
  point,
  record,
  strings,
  text,
} from './params'
import type {
  Annotation,
  FocusBox,
  Handlers,
  NiiVueHost,
  PlaneOutline,
  SlideAnnotation,
  View,
} from './view'
import { worldUnit } from './view'

// Shapes NiiVue outlines from two points, as the drawn ones are.
const ANNOTATION_SHAPES = [
  'rectangle',
  'ellipse',
  'circle',
  'line',
  'arrow',
] as const

const DRAWING_ACTIONS = [
  'create',
  'load',
  'undo',
  'redo',
  'close',
  'svg',
  'fill',
  'bucket',
] as const
const ANNOTATION_ACTIONS = [
  'add',
  'remove',
  'clear',
  'select',
  'set_text',
  'undo',
  'redo',
  'load',
  'set_style',
  'replace',
] as const
const SLIDE_ANNOTATION_ACTIONS = [
  'add',
  'remove',
  'set_label',
  'clear',
] as const

/** Slide base pixels from [[x, y], ...]. */
function slidePoints(params: Params): { x: number; y: number }[] {
  const value = params?.points
  if (
    !Array.isArray(value) ||
    value.length === 0 ||
    value.some(
      (p) =>
        !Array.isArray(p) ||
        p.length !== 2 ||
        !p.every((v) => typeof v === 'number' && Number.isFinite(v)),
    )
  )
    throw new Error('points must be a list of [x, y] in slide base pixels.')
  return value.map(([x, y]) => ({ x, y }))
}

const describeSlideAnnotation = (a: SlideAnnotation, full: boolean) => ({
  id: a.id,
  tool: a.tool,
  label: a.label,
  stats: a.stats,
  ...(full ? { points: a.points.map(({ x, y }) => [x, y]) } : {}),
})

/** NiiVue's colour for a picked brick, for a box given none. */
const BOX_COLOR = [1, 0.83, 0.28, 1]

/** A box from the tool's words: corners in mm, an optional colour and edge width. */
function boxFrom(given: unknown, what: string): FocusBox {
  if (!given || typeof given !== 'object' || Array.isArray(given))
    throw new Error(`${what} must be {min, max, color?, thickness?}.`)
  const box = given as Params
  const min = point(box, 'min')
  const max = point(box, 'max')
  if (min.some((v, i) => v >= max[i]))
    throw new Error(`${what}: each of min must be below max.`)
  let color = BOX_COLOR
  if (box.color !== undefined) {
    const c = box.color
    if (
      !Array.isArray(c) ||
      c.length < 3 ||
      c.length > 4 ||
      c.some((v) => typeof v !== 'number' || !(v >= 0 && v <= 1))
    )
      throw new Error(
        `${what}: color must be [r, g, b] or [r, g, b, a], each 0 to 1.`,
      )
    color = c.length === 3 ? [...c, 1] : [...c]
  }
  const thickness = number(box, 'thickness') ?? 2
  if (!(thickness > 0))
    throw new Error(`${what}: thickness must be above 0 pixels.`)
  return { min, max, color, thickness }
}

function outlineFrom(given: unknown, what: string): PlaneOutline {
  if (!given || typeof given !== 'object' || Array.isArray(given))
    throw new Error(
      `${what} must be {corners, color?, width?, is_slice_visible?}.`,
    )
  const o = given as Params
  if (!Array.isArray(o.corners) || o.corners.length < 3)
    throw new Error(`${what}: corners must be three or more [x, y, z] points.`)
  const cornersMM = o.corners.map((c, j) => {
    const key = `${what}.corners[${j}]`
    return point({ [key]: c }, key)
  })
  const width = number(o, 'width')
  if (width !== undefined && !(width > 0))
    throw new Error(`${what}: width must be above 0 pixels.`)
  return {
    cornersMM,
    color: color(o, 'color'),
    width,
    isSliceVisible: flag(o, 'is_slice_visible'),
  }
}

const MEASUREMENT_ACTIONS = [
  'add',
  'remove',
  'clear',
  'clear_angles',
  'clear_distances',
] as const

/** The annotation shapes a measurement or angle (drag mode or tool) makes. */
export const MEASURE_TYPES = ['measureLine', 'measureAngle']
/** Shapes NiiVue measures when given without stats (isMeasureTool, two-line). */
const REMEASURED_TYPES = [
  'measurePoint',
  'measureLine',
  'measureRect',
  'measureEllipse',
  'measureCircle',
  'measureSpline',
  'measureLivewire',
  'measureAngle',
  'measureCobbAngle',
  'bidirectional',
  'measureBidirectional',
]

/** Whether two JSON values match, their numbers within `tol`. */
function isNear(a: unknown, b: unknown, tol: number): boolean {
  if (typeof a === 'number' && typeof b === 'number')
    return Math.abs(a - b) <= tol
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return a === b
  const [ra, rb] = [a as Record<string, unknown>, b as Record<string, unknown>]
  const keys = new Set([...Object.keys(ra), ...Object.keys(rb)])
  return [...keys].every((k) => isNear(ra[k], rb[k], tol))
}

/** What a shape's stats are measured from: its plane, anchor and outline. */
const geometry = (a: Annotation) => [
  a.sliceType,
  a.slicePosition,
  a.anchorMM,
  a.shape,
  a.polygons,
]

/** Measurements whose stats come from their outline alone, not voxels. */
const SHAPE_ONLY_TYPES = [
  'measureLine',
  'measureAngle',
  'measureCobbAngle',
  'bidirectional',
  'measureBidirectional',
]
type Point = { x: number; y: number }
const isPoint = (v: unknown): v is Point =>
  typeof (v as Point | null)?.x === 'number' &&
  typeof (v as Point | null)?.y === 'number'
/** `v` with every in-plane point moved by (dx, dy). */
const shifted = (v: unknown, dx: number, dy: number): unknown =>
  isPoint(v)
    ? { ...v, x: v.x + dx, y: v.y + dy }
    : Array.isArray(v)
      ? v.map((e) => shifted(e, dx, dy))
      : v && typeof v === 'object'
        ? Object.fromEntries(
            Object.entries(v).map(([k, e]) => [k, shifted(e, dx, dy)]),
          )
        : v
/** The largest magnitude among `v`'s numbers. */
const maxAbs = (v: unknown): number =>
  typeof v === 'number'
    ? Math.abs(v)
    : v && typeof v === 'object'
      ? Math.max(0, ...Object.values(v).map(maxAbs))
      : 0
/**
 * Whether `b` is `a` moved rigidly within or along one slice. Only roundoff is
 * allowed (a few ulps of the largest coordinate): a unit-free tolerance (no
 * volume) could hide a resize, and coordinates rewritten to fewer digits are
 * not taken for a move.
 */
function isTranslated(a: Annotation, b: Annotation): boolean {
  const [pa, pb] = [a.shape?.start, b.shape?.start]
  const [from, to] = [
    [a.shape, a.polygons],
    [b.shape, b.polygons],
  ]
  return (
    a.sliceType === b.sliceType &&
    isPoint(pa) &&
    isPoint(pb) &&
    isNear(
      shifted(from, pb.x - pa.x, pb.y - pa.y),
      to,
      4 * Number.EPSILON * Math.max(1, maxAbs(from), maxAbs(to)),
    )
  )
}

/**
 * `anchor` moved along its slice's depth axis: onto the layer through the
 * crosshair when `to` is the crosshair's depth (where_am_i's slice, as the
 * viewer shows it), else by `to - from` (a listed depth changed).
 */
function movedAnchor(
  view: View,
  anchor: [number, number, number],
  sliceType: number,
  from: number,
  to: number,
  tol: number,
): [number, number, number] {
  type Vec = [number, number, number]
  const axis = 2 - sliceType
  const moved: Vec = [...anchor]
  moved[axis] += to - from
  const cross = view.getCrosshairPos()
  const o = view.vox2mm?.([0, 0, 0])
  if (Math.abs(cross[axis] - to) > tol || !o) return moved
  // The layer's normal: the cross of its two in-plane voxel columns.
  // (Its sign cancels in the ratio below.)
  const [u, v] = [0, 1, 2]
    .filter((d) => d !== axis)
    .map((d): Vec => {
      const p = view.vox2mm?.([0, 1, 2].map((i) => (i === d ? 1 : 0)))
      return p ? [p[0] - o[0], p[1] - o[1], p[2] - o[2]] : [0, 0, 0]
    }) as [Vec, Vec]
  const n = [
    u[1] * v[2] - u[2] * v[1],
    u[2] * v[0] - u[0] * v[2],
    u[0] * v[1] - u[1] * v[0],
  ]
  const nAxis = n[axis] ?? 0
  if (Math.abs(nAxis) < 1e-12) return moved
  const along = n.reduce(
    (sum, ni, i) => sum + ni * ((cross[i] ?? 0) - anchor[i]),
    0,
  )
  moved[axis] = anchor[axis] + along / nAxis
  return moved
}

/**
 * A measureLine annotation from `start` to `end` (mm) on a slice plane: the
 * one with the smallest extent unless given, through `start`. Built as NiiVue's
 * measure tool builds one (slice-2D ends, a thin-line polygon, the length).
 * Both ends must lie in that slice: a measurement is drawn on one, and
 * projecting an end onto it would change the distance asked for.
 */
function measureLine(
  start: [number, number, number],
  end: [number, number, number],
  slice: number | undefined,
  style: Record<string, unknown>,
): Annotation {
  if (slice !== undefined && slice > 2)
    throw new Error(
      'A measurement lies in an axial, coronal or sagittal slice.',
    )
  const extent = [0, 1, 2].map((i) => Math.abs(end[i] - start[i]))
  // Axial drops z, coronal y, sagittal x.
  const depth =
    slice === undefined ? extent.indexOf(Math.min(...extent)) : 2 - slice
  const sliceType = [2, 1, 0][depth] ?? 0
  const off = Math.abs(end[depth] - start[depth])
  if (off > 1e-3)
    throw new Error(
      `start_mm and end_mm must lie in one axial, coronal or sagittal slice; they are ${off.toFixed(3)} mm apart across it.`,
    )
  const [u, v] = [0, 1, 2].filter((i) => i !== depth) as [number, number]
  const a = { x: start[u], y: start[v] }
  const b = { x: end[u], y: end[v] }
  const length = Math.hypot(b.x - a.x, b.y - a.y)
  if (!(length > 0))
    throw new Error('start_mm and end_mm must differ on the slice plane.')
  const width = typeof style.strokeWidth === 'number' ? style.strokeWidth : 1
  const px = (-(b.y - a.y) / length) * (width / 2)
  const py = ((b.x - a.x) / length) * (width / 2)
  return {
    id: crypto.randomUUID(),
    label: 1,
    group: 'default',
    sliceType,
    slicePosition: start[depth],
    anchorMM: [...start],
    polygons: [
      {
        outer: [
          { x: a.x + px, y: a.y + py },
          { x: b.x + px, y: b.y + py },
          { x: b.x - px, y: b.y - py },
          { x: a.x - px, y: a.y - py },
        ],
        holes: [],
      },
    ],
    style,
    shape: { type: 'measureLine', start: a, end: b, width },
    stats: { area: 0, min: 0, mean: 0, max: 0, stdDev: 0, length },
  }
}

/** A measure annotation as the measurement tools report it. */
function describeMeasurement(a: Annotation) {
  return {
    id: a.id,
    type: a.shape?.type,
    slice: nameFor(SLICE_TYPES, a.sliceType),
    slicePosition: a.slicePosition,
    ...(a.stats?.length === undefined ? {} : { length: a.stats.length }),
    ...(a.stats?.angle === undefined ? {} : { angle: a.stats.angle }),
    ...(a.text ? { text: a.text } : {}),
  }
}

/** An annotation as the tools report it, its polygons left out unless asked. */
function describeAnnotation(a: Annotation, full: boolean) {
  const { polygons, ...rest } = a
  return {
    ...rest,
    slice: nameFor(SLICE_TYPES, a.sliceType),
    ...(full ? { polygons } : { polygonCount: polygons.length }),
  }
}

/** The handlers for the drawing, annotation and measurement tools. */
export function markHandlers(host: NiiVueHost): Handlers {
  const { view } = host

  const slideAnnotations = () => {
    if (!host.slideAnnotations)
      throw new Error('This page has no slide annotations.')
    return host.slideAnnotations
  }
  const annotations = () => {
    if (!view.annotations)
      throw new Error("This page's NiiVue has no annotations.")
    return view.annotations
  }
  const measurements = (types = MEASURE_TYPES) =>
    annotations().filter((a) => types.includes(String(a.shape?.type)))
  const requireVolume = () => {
    if (!view.volumes[0])
      throw new Error('No volume is loaded yet. Call load_volume first.')
  }

  return {
    async edit_drawing(params: Params) {
      requireVolume()
      host.beforeAnswer?.()
      const action = choice(params, 'action', DRAWING_ACTIONS)
      if (!action)
        throw new Error(
          `edit_drawing needs an action: one of ${DRAWING_ACTIONS.join(', ')}.`,
        )
      const missing = () =>
        new Error(`This page's NiiVue cannot ${action} a drawing.`)
      switch (action) {
        case 'create':
          if (!view.createEmptyDrawing) throw missing()
          view.createEmptyDrawing()
          break
        case 'load': {
          if (!view.loadDrawing) throw missing()
          const url = text(params, 'url')
          if (!url) throw new Error('Loading a drawing needs a url.')
          let ok = false
          try {
            ok = await view.loadDrawing(url)
          } catch (error) {
            const why = error instanceof Error ? error.message : String(error)
            throw new Error(`The drawing at ${url} could not be loaded: ${why}`)
          }
          if (!ok)
            throw new Error(
              `The drawing at ${url} could not be loaded: it is not a uint8 label image voxel-aligned with the base volume, or a later drawing call replaced it.`,
            )
          break
        }
        case 'undo':
          if (!view.drawUndo) throw missing()
          view.drawUndo()
          break
        case 'redo':
          if (!view.drawRedo) throw missing()
          view.drawRedo()
          break
        case 'bucket': {
          if (!view.drawBucketFill) throw missing()
          const plane = mapped(params, 'slice', SLICE_TYPES)
          if (plane !== undefined && plane > SLICE_TYPES.sagittal)
            throw new Error(
              'A bucket fill stays in an axial, coronal or sagittal slice, or omits slice for 3D.',
            )
          const filled = view.drawBucketFill(point(params, 'start_mm'), plane)
          view.drawScene()
          return { action, filled }
        }
        case 'close':
          if (!view.closeDrawing) throw missing()
          view.closeDrawing()
          break
        case 'fill': {
          if (!view.drawShapeFill) throw missing()
          const shape = choice(params, 'shape', Object.keys(PEN_SHAPES))
          if (!shape)
            throw new Error(
              `Filling needs a shape: one of ${Object.keys(PEN_SHAPES).join(', ')}.`,
            )
          const plane =
            mapped(params, 'slice', SLICE_TYPES) ?? SLICE_TYPES.axial
          if (plane > SLICE_TYPES.sagittal)
            throw new Error(
              'A fill lies in an axial, coronal or sagittal slice.',
            )
          const filled = view.drawShapeFill(
            PEN_SHAPES[shape as keyof typeof PEN_SHAPES],
            point(params, 'start_mm'),
            point(params, 'end_mm'),
            plane,
          )
          if (!filled)
            throw new Error(
              'There is no drawing to fill. Create or load one first.',
            )
          break
        }
        case 'svg': {
          if (!view.drawingToSVG)
            throw new Error("This page's NiiVue cannot trace a drawing as SVG.")
          const svg = view.drawingToSVG(
            mapped(params, 'slice', SLICE_TYPES),
            integer(params, 'slice_index'),
          )
          if (svg === null) throw new Error('There is no drawing to trace.')
          return { action, svg }
        }
      }
      view.drawScene()
      return { action }
    },

    list_annotations(params: Params) {
      host.beforeAnswer?.()
      const all = annotations()
      const full = flag(params, 'polygons') ?? false
      const out: Record<string, unknown> = {
        annotations: all.map((a) => describeAnnotation(a, full)),
        unit: worldUnit(view),
        ...(view.selectedAnnotation === undefined
          ? {}
          : { selected: view.selectedAnnotation }),
        ...(view.annotationStyle === undefined
          ? {}
          : { style: view.annotationStyle }),
      }
      if (flag(params, 'json')) {
        if (!view.getAnnotationsJSON)
          throw new Error(
            "This page's NiiVue cannot give its annotations as JSON.",
          )
        out.json = view.getAnnotationsJSON()
      }
      if (flag(params, 'svg')) {
        if (!view.annotationsToSVG)
          throw new Error(
            "This page's NiiVue cannot trace its annotations as SVG.",
          )
        out.svg = view.annotationsToSVG(
          mapped(params, 'slice', SLICE_TYPES),
          number(params, 'slice_position'),
        )
      }
      return out
    },

    edit_annotations(params: Params) {
      host.beforeAnswer?.()
      const action = choice(params, 'action', ANNOTATION_ACTIONS)
      if (!action)
        throw new Error(
          `edit_annotations needs an action: one of ${ANNOTATION_ACTIONS.join(', ')}.`,
        )
      const missing = () =>
        new Error(
          `This page's NiiVue cannot ${action.replace('_', ' ')} an annotation.`,
        )
      const id = text(params, 'id')
      // NiiVue outlines a shape given by its corners and anchors it on the
      // layer the slice at its slicePosition shows through the crosshair, as
      // the agent gives slicePosition. On an oblique volume that layer is
      // tilted, so slicePosition alone misses the slices.
      const placed = (made: Annotation): Annotation => {
        const done = view.placeAnnotation?.(made) ?? made
        if (done.polygons.length === 0 && done.shape?.type !== 'text')
          throw view.placeAnnotation
            ? new Error(
                `The ${String(done.shape?.type)} from start to end is too small to draw. Its minimum size is a fraction of a world unit, whatever the volume's unit, so a shape of a few voxels on a metre-unit volume is refused.`,
              )
            : missing()
        return done
      }
      const needId = () => {
        if (!id) throw new Error(`Action ${action} needs the annotation's id.`)
        if (!annotations().some((a) => a.id === id))
          throw new Error(`There is no annotation with the id "${id}".`)
        return id
      }
      switch (action) {
        case 'add': {
          if (!view.addAnnotation) throw missing()
          const given = record(params, 'annotation')
          if (!given)
            throw new Error(
              'Adding needs annotation: a NiiVue VectorAnnotation as JSON.',
            )
          view.addAnnotation(placed(annotationFrom(given)))
          break
        }
        case 'replace': {
          if (!view.replaceAnnotations) throw missing()
          const ids = strings(params, 'ids') ?? []
          const given = params?.annotations
          if (!Array.isArray(given))
            throw new Error(
              'Replacing needs annotations: a list of NiiVue VectorAnnotations as JSON (may be empty).',
            )
          const unknown = ids.find(
            (i) => !annotations().some((a) => a.id === i),
          )
          if (unknown !== undefined)
            throw new Error(`There is no annotation with the id "${unknown}".`)
          // A hundredth of a voxel, as 0.01 is on 1 mm data: a retyped float
          // is not a move, one slice of metre-unit data is.
          const pix = (
            view.volumes[0] as { pixDimsRAS?: ArrayLike<number> } | undefined
          )?.pixDimsRAS
          const tol = pix ? 0.01 * Math.min(pix[1], pix[2], pix[3]) : 0.01
          view.replaceAnnotations(
            ids,
            given.map((g) => {
              const made = annotationFrom(g as Record<string, unknown>)
              const hasItsAnchor = (a: Annotation) =>
                !!a.anchorMM &&
                !!made.anchorMM &&
                // A quarter voxel: an echoed, rounded anchor is still its own.
                isNear(a.anchorMM, made.anchorMM, 25 * tol)
              // A renamed shape's source is the replaced one whose anchor it
              // carries, or the only one a one-for-one replace drops.
              const old =
                annotations().find((a) => a.id === made.id) ??
                annotations().find(
                  (a) => ids.includes(a.id) && hasItsAnchor(a),
                ) ??
                (ids.length === 1 && given.length === 1
                  ? annotations().find((a) => a.id === ids[0])
                  : undefined)
              // A listed copy moved to another slice still carries its old
              // anchor, which would pin it there.
              const isMoved =
                !!old &&
                (old.sliceType !== made.sliceType ||
                  Math.abs(old.slicePosition - made.slicePosition) > tol)
              // An outlined shape given new polygons keeps them. Given its
              // stored ones or none (a listing echoes or omits them), it keeps
              // its stored outline, holes and, on its slice, anchor if its
              // shape is unchanged (to a retyped float), and is outlined afresh
              // if resized.
              if (
                old &&
                ANNOTATION_SHAPES.includes(made.shape?.type as never) &&
                (made.polygons.length === 0 ||
                  isNear(made.polygons, old.polygons, tol))
              )
                if (isNear(old.shape, made.shape, tol)) {
                  made.polygons = structuredClone(old.polygons)
                  if (!isMoved && !made.anchorMM && old.anchorMM)
                    made.anchorMM = old.anchorMM
                } else made.polygons = []
              // Stats of other (or unknown) geometry may be stale: NiiVue
              // remeasures the shapes it can, with a volume loaded. Without
              // one, an appended shape keeps the stats it is given (as `add`
              // does): one replacing unmatched ids may be an edit, so drops
              // them. Only an outline measure moved rigidly keeps its own.
              const type = String(made.shape?.type)
              const hasVolume = view.volumes.length > 0
              if (
                REMEASURED_TYPES.includes(type) &&
                (old
                  ? !isNear(geometry(old), geometry(made), 0) &&
                    (hasVolume ||
                      !SHAPE_ONLY_TYPES.includes(type) ||
                      !isTranslated(old, made))
                  : hasVolume || ids.length > 0)
              )
                delete made.stats
              if (isMoved && hasItsAnchor(old)) {
                // On a tilted volume a depth picks a layer only with an in-plane
                // point, so the anchor is moved along the depth axis rather than
                // rebuilt from the scalar. Another orientation re-derives it.
                if (old.sliceType === made.sliceType && old.anchorMM)
                  made.anchorMM = movedAnchor(
                    view,
                    old.anchorMM,
                    made.sliceType,
                    old.slicePosition,
                    made.slicePosition,
                    tol,
                  )
                else delete made.anchorMM
              }
              // One left on its slice with nothing to outline keeps its
              // place; a new or moved one is placed as an add is.
              const isKept =
                !!old &&
                !isMoved &&
                (made.polygons.length > 0 || made.shape?.type === 'text')
              return isKept ? made : placed(made)
            }),
            flag(params, 'is_undoable') ?? false,
          )
          break
        }
        case 'remove': {
          const ids = strings(params, 'ids')
          const isUndoable = flag(params, 'is_undoable') ?? false
          if (!ids) {
            if (!view.removeAnnotation) throw missing()
            view.removeAnnotation(needId(), isUndoable)
            break
          }
          if (!view.removeAnnotations) throw missing()
          const unknown = ids.find(
            (i) => !annotations().some((a) => a.id === i),
          )
          if (unknown !== undefined)
            throw new Error(`There is no annotation with the id "${unknown}".`)
          view.removeAnnotations(ids, isUndoable)
          break
        }
        case 'clear':
          if (!view.clearAnnotations) throw missing()
          view.clearAnnotations()
          break
        case 'select':
          if (!view.selectAnnotation) throw missing()
          view.selectAnnotation(id === undefined ? null : needId())
          break
        case 'set_text': {
          if (!view.setAnnotationText) throw missing()
          const label = params?.text
          if (typeof label !== 'string') throw new Error('set_text needs text.')
          view.setAnnotationText(needId(), label)
          break
        }
        case 'undo':
          if (!view.annotationUndo) throw missing()
          view.annotationUndo()
          break
        case 'redo':
          if (!view.annotationRedo) throw missing()
          view.annotationRedo()
          break
        case 'load': {
          if (!view.loadAnnotationsJSON) throw missing()
          const json = params?.json
          if (typeof json !== 'string' || !json.trim())
            throw new Error(
              'Loading needs json: the annotations as list_annotations gives them.',
            )
          view.loadAnnotationsJSON(json)
          break
        }
        case 'set_style': {
          if (view.annotationStyle === undefined)
            throw new Error(
              "This page's NiiVue has no style for the annotations drawn by hand.",
            )
          const given = record(params, 'style')
          if (!given)
            throw new Error(
              'set_style needs style: {fillColor, strokeColor, strokeWidth}, any of them.',
            )
          // Over the current style, so a field left out keeps its value.
          view.annotationStyle = styleFrom({
            ...view.annotationStyle,
            ...given,
          })
          break
        }
      }
      view.drawScene()
      return {
        action,
        ...(action === 'set_style' ? { style: view.annotationStyle } : {}),
        ...(id ? { id } : {}),
        count: annotations().length,
        ...(view.selectedAnnotation === undefined
          ? {}
          : { selected: view.selectedAnnotation }),
      }
    },

    set_boxes(params: Params) {
      host.beforeAnswer?.()
      if (view.focusBox === undefined || view.lodBoxes === undefined)
        throw new Error(
          "This page's NiiVue cannot outline boxes on the render.",
        )
      const focus = params?.focus
      const list = params?.boxes
      if (focus === undefined && list === undefined)
        throw new Error(
          'set_boxes needs focus, boxes, or both; null takes either down.',
        )
      if (list !== undefined && list !== null && !Array.isArray(list))
        throw new Error('boxes must be a list of boxes.')
      if (Array.isArray(list) && list.length > MAX_BOXES)
        throw new Error(`At most ${MAX_BOXES} boxes at once.`)
      // Every box is read before NiiVue is touched, so a refused call
      // leaves the render as it was.
      const one = focus ? boxFrom(focus, 'focus') : null
      const many = Array.isArray(list)
        ? list.map((b, i) => boxFrom(b, `boxes[${i}]`))
        : null
      if (focus !== undefined) view.focusBox = one
      if (list !== undefined) view.lodBoxes = many?.length ? many : null
      view.drawScene()
      return {
        focus: view.focusBox,
        boxes: view.lodBoxes?.length ?? 0,
        unit: worldUnit(view),
      }
    },

    set_plane_outlines(params: Params) {
      host.beforeAnswer?.()
      if (view.planeOutlines === undefined)
        throw new Error("This page's NiiVue cannot outline rectangles.")
      const list = params?.outlines ?? []
      if (!Array.isArray(list))
        throw new Error('outlines must be a list of rectangles, or null.')
      if (list.length > MAX_PLANE_OUTLINES)
        throw new Error(`At most ${MAX_PLANE_OUTLINES} outlines at once.`)
      // Every outline is read before NiiVue is touched, so a refused call
      // leaves the scene as it was. NiiVue's setter redraws.
      view.planeOutlines = list.map((o, i) => outlineFrom(o, `outlines[${i}]`))
      return { outlines: view.planeOutlines.length }
    },

    list_slide_annotations(params: Params) {
      host.beforeAnswer?.()
      const full = flag(params, 'points') ?? false
      return {
        annotations: slideAnnotations()
          .list()
          .map((a) => describeSlideAnnotation(a, full)),
      }
    },

    edit_slide_annotations(params: Params) {
      host.beforeAnswer?.()
      const store = slideAnnotations()
      const action = choice(params, 'action', SLIDE_ANNOTATION_ACTIONS)
      if (!action)
        throw new Error(
          `edit_slide_annotations needs an action: one of ${SLIDE_ANNOTATION_ACTIONS.join(', ')}.`,
        )
      const label = params?.label
      if (label !== undefined && typeof label !== 'string')
        throw new Error('label must be text.')
      const id = text(params, 'id')
      const out: Record<string, unknown> = {}
      switch (action) {
        case 'add': {
          const tool = choice(params, 'tool', SLIDE_ANNOTATION_TOOLS)
          if (!tool)
            throw new Error(
              `Adding needs tool: one of ${SLIDE_ANNOTATION_TOOLS.join(', ')}.`,
            )
          const made = store.add(tool, slidePoints(params), label)
          if (!made) throw new Error(`Wrong number of points for a ${tool}.`)
          out.annotation = describeSlideAnnotation(made, false)
          break
        }
        case 'remove':
        case 'set_label': {
          if (!id)
            throw new Error(`Action ${action} needs the annotation's id.`)
          if (action === 'set_label' && label === undefined)
            throw new Error('set_label needs label.')
          const found =
            action === 'remove'
              ? store.remove(id)
              : store.setLabel(id, label as string)
          if (!found)
            throw new Error(`There is no slide annotation with the id "${id}".`)
          break
        }
        case 'clear':
          store.clear()
      }
      out.count = store.list().length
      return out
    },

    list_measurements() {
      host.beforeAnswer?.()
      return {
        measurements: measurements().map(describeMeasurement),
        unit: worldUnit(view),
      }
    },

    edit_measurements(params: Params) {
      host.beforeAnswer?.()
      const action = choice(params, 'action', MEASUREMENT_ACTIONS)
      if (!action)
        throw new Error(
          `edit_measurements needs an action: one of ${MEASUREMENT_ACTIONS.join(', ')}.`,
        )
      let id: string | undefined
      if (action === 'add') {
        if (!view.addAnnotation)
          throw new Error("This page's NiiVue cannot add measurements.")
        const added = measureLine(
          point(params, 'start_mm'),
          point(params, 'end_mm'),
          mapped(params, 'slice', SLICE_TYPES),
          styleFrom(view.annotationStyle),
        )
        view.addAnnotation(added, true)
        id = added.id
      } else {
        if (!view.removeAnnotations)
          throw new Error("This page's NiiVue cannot remove measurements.")
        let ids: string[]
        if (action === 'remove') {
          ids = strings(params, 'ids') ?? []
          if (ids.length === 0)
            throw new Error(
              'Removing needs ids, as list_measurements gives them.',
            )
          const unknown = ids.find(
            (i) => !measurements().some((a) => a.id === i),
          )
          if (unknown !== undefined)
            throw new Error(`There is no measurement with the id "${unknown}".`)
        } else {
          const types =
            action === 'clear_angles'
              ? ['measureAngle']
              : action === 'clear_distances'
                ? ['measureLine']
                : MEASURE_TYPES
          ids = measurements(types).map((a) => a.id)
        }
        view.removeAnnotations(ids, true)
      }
      view.drawScene()
      return {
        action,
        ...(id ? { id } : {}),
        measurements: measurements().map(describeMeasurement),
        unit: worldUnit(view),
      }
    },
  }
}

/** A point as NiiVue keeps it, from `[x, y]` or `{x, y}`, in mm on the slice plane. */
function pointFrom(given: unknown): { x: number; y: number } {
  const pair = Array.isArray(given)
    ? given
    : given && typeof given === 'object'
      ? [(given as { x?: unknown }).x, (given as { y?: unknown }).y]
      : []
  const [x, y] = pair
  if (
    typeof x !== 'number' ||
    typeof y !== 'number' ||
    !Number.isFinite(x) ||
    !Number.isFinite(y)
  )
    throw new Error(
      'Each polygon point must be [x, y] or {x, y}, in mm on the slice plane.',
    )
  return { x, y }
}

const RED: [number, number, number, number] = [1, 0, 0, 1]

/** A VectorAnnotation from an agent's JSON, or an error naming what is missing. */
function annotationFrom(made: Record<string, unknown>): Annotation {
  const { id, sliceType, slicePosition } = made
  const shape = made.shape as
    | {
        type?: unknown
        start?: { x?: unknown; y?: unknown }
        end?: { x?: unknown; y?: unknown }
        width?: unknown
        nodes?: unknown
      }
    | undefined
  const isAt = (p?: { x?: unknown; y?: unknown }) =>
    Number.isFinite(p?.x) && Number.isFinite(p?.y)
  const end = shape?.end
  // A text note is laid out from its shape's end, and NiiVue outlines a
  // shape from its corners, so either may come without polygons.
  const isText = shape?.type === 'text' && isAt(end)
  const isShape =
    ANNOTATION_SHAPES.includes(shape?.type as never) &&
    isAt(shape?.start) &&
    isAt(end)
  const polygons = made.polygons ?? (isText || isShape ? [] : undefined)
  if (
    typeof id !== 'string' ||
    !Array.isArray(polygons) ||
    (polygons.length === 0 && !isText && !isShape) ||
    typeof sliceType !== 'number' ||
    typeof slicePosition !== 'number' ||
    !Number.isFinite(slicePosition)
  )
    throw new Error(
      `annotation needs at least id, sliceType, slicePosition and polygons (or a shape: text with its end, or ${ANNOTATION_SHAPES.join(', ')} with start and end).`,
    )
  // NiiVue projects every shape's start and end to draw and edit it.
  if (shape && !isText && !(isAt(shape.start) && isAt(end)))
    throw new Error(
      'shape needs start and end {x, y} in mm (a text note: its end).',
    )
  if (made.text !== undefined && typeof made.text !== 'string')
    throw new Error('annotation text must be a string.')
  const width = shape?.width
  if (
    width !== undefined &&
    !(typeof width === 'number' && Number.isFinite(width) && width > 0)
  )
    throw new Error('shape.width must be a positive number of world units.')
  const nodes = shape?.nodes
  if (
    nodes !== undefined &&
    !(
      Array.isArray(nodes) &&
      nodes.every((n) => isAt(n?.anchor) && isAt(n?.in) && isAt(n?.out))
    )
  )
    throw new Error(
      'shape.nodes must be bezier nodes, each with anchor, in and out {x, y}.',
    )
  const { anchorMM } = made
  if (
    anchorMM !== undefined &&
    !(
      Array.isArray(anchorMM) &&
      anchorMM.length === 3 &&
      anchorMM.every(Number.isFinite)
    )
  )
    throw new Error(
      'annotation anchorMM must be [x, y, z], three finite numbers.',
    )
  const style = styleFrom(made.style)
  // A text note needs only its end; its start, which NiiVue reads, defaults to it.
  const textShape = isText && !shape?.start ? { ...shape, start: end } : shape
  return {
    ...made,
    id,
    sliceType,
    slicePosition,
    label: typeof made.label === 'number' ? made.label : 1,
    group: typeof made.group === 'string' ? made.group : 'default',
    style,
    ...(textShape === shape ? {} : { shape: textShape }),
    polygons: polygons.map(polygonFrom),
  } as Annotation
}

/**
 * An annotation's style as NiiVue needs it, every field present. NiiVue 1.0
 * reads fillColor, strokeColor and strokeWidth at draw time with no defaults
 * of its own, so a missing one would draw nothing; the defaults here are
 * NiiVue's for a drawn annotation, and a fill given no colour takes the
 * stroke's at a third of its alpha.
 */
function styleFrom(given: unknown): Record<string, unknown> {
  const style =
    given && typeof given === 'object' ? (given as Record<string, unknown>) : {}
  const colour = (
    key: string,
  ): [number, number, number, number] | undefined => {
    const value = style[key]
    if (value === undefined) return undefined
    if (
      !Array.isArray(value) ||
      value.length !== 4 ||
      value.some((n) => typeof n !== 'number' || !(n >= 0 && n <= 1))
    )
      throw new Error(`style.${key} must be [r, g, b, a], each 0 to 1.`)
    return value as [number, number, number, number]
  }
  const strokeColor = colour('strokeColor') ?? RED
  const fillColor = colour('fillColor') ?? [
    strokeColor[0],
    strokeColor[1],
    strokeColor[2],
    strokeColor[3] * 0.3,
  ]
  const strokeWidth = style.strokeWidth ?? 2
  if (
    typeof strokeWidth !== 'number' ||
    !(strokeWidth >= 0) ||
    !Number.isFinite(strokeWidth)
  )
    throw new Error('style.strokeWidth must be a number of pixels, 0 or more.')
  // Only what NiiVue reads: anything else would ride along into its saved
  // annotations unchecked.
  return { fillColor, strokeColor, strokeWidth }
}

/**
 * A polygon as NiiVue keeps it, `{outer, holes}`, from that or from a bare
 * list of points. NiiVue 1.0 takes what it is given and reads `outer` and
 * `holes` at draw time, so a point list handed straight through would
 * break the render and the svg trace.
 */
function polygonFrom(given: unknown): {
  outer: { x: number; y: number }[]
  holes: { x: number; y: number }[][]
} {
  const shaped =
    given && typeof given === 'object' && !Array.isArray(given)
      ? (given as { outer?: unknown; holes?: unknown })
      : undefined
  const outer = shaped ? shaped.outer : given
  if (!Array.isArray(outer) || outer.length < 3)
    throw new Error(
      'Each polygon needs at least three points: a list of them, or {outer, holes}.',
    )
  const holes = shaped?.holes ?? []
  if (!Array.isArray(holes) || holes.some((h) => !Array.isArray(h)))
    throw new Error("A polygon's holes must be a list of point lists.")
  return {
    outer: outer.map(pointFrom),
    holes: holes.map((hole: unknown[]) => hole.map(pointFrom)),
  }
}
