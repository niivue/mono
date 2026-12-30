import {
  buildTextLabel,
  type LineData,
  layoutTextLabel,
  type TextLabelStyle,
} from '@niivue/uikit'
import { type vec3, vec4 } from 'gl-matrix'
import { pointInRing } from '@/annotation/pointInRing'
import { boundsCorners } from '@/annotation/selection'
import { textOf, textScaleOf } from '@/annotation/shapes'
import {
  annotationAnchorMM,
  isOnSlice,
  mmToSlice2D,
  slice2DToMM,
  slice2DToMMOnPlane,
} from '@/annotation/sliceProjection'
import { triangulatePolygon } from '@/annotation/triangulate'
import { slicePlaneEquation } from '@/math/NVTransforms'
import { SLICE_TYPE, sliceTypeDim } from '@/NVConstants'
import type NVModel from '@/NVModel'
import type {
  AnnotationCalibration,
  AnnotationPoint,
  AnnotationScreenShape,
  AnnotationStats,
  AnnotationTool,
  VectorAnnotation,
} from '@/NVTypes'
import { BACK_PADDING, type GlyphBatch } from '@/view/NVFont'
import { projectMMToCanvas, tilePlane } from '@/view/sliceUtils'
import { explodeOffsetMMAtFrac, renderedExplode } from '@/volume/ChunkExplode'
import { displayUnit } from '@/volume/utils'
import type { NVFontRenderer } from './NVFontRenderer'
import type { BuildLineFn } from './NVLine'
import {
  bidirectionalLabelDir,
  buildRulers,
  fitLabel,
  labelAway,
  measureTextBack,
  type RulerFont,
  segmentInBounds,
} from './NVMeasurement'
import type { SliceTile } from './NVSliceLayout'

type TextFont = Pick<NVFontRenderer, 'fontPx' | 'metrics'>

export type AnnotationRenderData = {
  fillVertices: Float32Array
  fillIndices: Uint32Array
  strokeLines: LineData[]
  labels: GlyphBatch[]
}

function isInTile(x: number, y: number, ltwh: number[]): boolean {
  const [tx, ty, tw, th] = ltwh
  return x >= tx && x <= tx + tw && y >= ty && y <= ty + th
}

/**
 * Half a voxel: along `planeNormal` (a slice's depth, so a shape shows on the
 * one slice it was drawn on, as isOnSliceOf merges), else the largest voxel
 * side (an in-plane distance).
 */
export function computeTolerance(
  model: NVModel,
  planeNormal?: ArrayLike<number>,
): number {
  const vol = model.getVolumes()[0]
  if (!vol?.pixDimsRAS) return 0.5
  const pd = vol.pixDimsRAS
  const m = model.mm2tex
  const dims = vol.dimsRAS
  if (!planeNormal || !m || !dims) return Math.max(pd[1], pd[2], pd[3]) * 0.5
  // Voxel index d = g·mm + c (g = row d of mm2tex times dims[d]) steps g·n per
  // mm along n, so its layers lie 1/|g·n| apart; use the axis most along n.
  let step = 0
  let bestCos = -1
  for (let d = 0; d < 3; d++) {
    const g = [m[d], m[4 + d], m[8 + d]].map((v) => v * dims[d + 1])
    const gn = Math.abs(
      g[0] * planeNormal[0] + g[1] * planeNormal[1] + g[2] * planeNormal[2],
    )
    const cos = gn / Math.hypot(g[0], g[1], g[2])
    if (cos > bestCos) [bestCos, step] = [cos, gn]
  }
  return 0.5 / step
}

const CURSOR_SEGMENTS = 32

function buildBrushCursor(
  model: NVModel,
  screenSlices: SliceTile[],
  buildLine: BuildLineFn,
  strokeLines: LineData[],
): void {
  const cursor = model._annotationCursor
  if (!cursor) return
  const cfg = model.annotation
  if (!cfg.isEnabled) return
  // Erasing is a brush stroke whatever the tool; Edit draws nothing.
  if (!cfg.isErasing && (cfg.tool !== 'freehand' || cfg.pressMode === 'edit'))
    return
  const radius = cfg.brushRadius
  if (radius <= 0) return

  const { mm, sliceType } = cursor
  const [sr, sg, sb, sa] = cfg.isErasing
    ? ([1, 0.3, 0.3, 0.8] as const)
    : cfg.style.strokeColor
  const strokeW = cfg.style.strokeWidth

  for (const tile of screenSlices) {
    if (tile.axCorSag !== sliceType) continue
    const plane = tilePlane(tile)
    if (!plane) continue
    const { mvp, ltwh, pn, pp } = plane
    if (!isOnSlice(mm, pn, pp, computeTolerance(model, pn))) continue

    // Generate circle points in mm-space on the slice plane
    const circleCanvas: [number, number][] = []
    for (let i = 0; i < CURSOR_SEGMENTS; i++) {
      const angle = (i / CURSOR_SEGMENTS) * Math.PI * 2
      const dx = Math.cos(angle) * radius
      const dy = Math.sin(angle) * radius
      // Offset in the two in-plane axes
      const ptMM: [number, number, number] = [mm[0], mm[1], mm[2]]
      if (sliceType === SLICE_TYPE.AXIAL) {
        ptMM[0] += dx
        ptMM[1] += dy
      } else if (sliceType === SLICE_TYPE.CORONAL) {
        ptMM[0] += dx
        ptMM[2] += dy
      } else {
        ptMM[1] += dx
        ptMM[2] += dy
      } // SAGITTAL
      // As strokes do, follow the slice. World tiles look along the dropped
      // axis, so there it changes nothing.
      const onSlice = tile.frame
        ? slice2DToMMOnPlane(mmToSlice2D(ptMM, sliceType), sliceType, pn, pp)
        : ptMM
      circleCanvas.push(projectMMToCanvas(onSlice, mvp, ltwh))
    }

    for (let i = 0; i < CURSOR_SEGMENTS; i++) {
      const a = circleCanvas[i] as [number, number]
      const b = circleCanvas[(i + 1) % CURSOR_SEGMENTS] as [number, number]
      strokeLines.push(
        buildLine(a[0], a[1], b[0], b[1], strokeW, [sr, sg, sb, sa]),
      )
    }
  }
}

function buildSelectionHandles(
  model: NVModel,
  screenSlices: SliceTile[],
  buildLine: BuildLineFn,
  fillVerts: number[],
  fillIndices: number[],
  strokeLines: LineData[],
  startOffset: number,
  dpr: number,
): number {
  const sel = model._annotationSelection
  if (!sel) return startOffset
  const ann = model.annotations.find((a) => a.id === sel.annotationId)
  if (!ann || model.annotationIsHidden?.(ann)) return startOffset
  const handleSize = 4 * dpr // canvas pixels
  let offset = startOffset
  const anchor = annotationAnchorMM(ann)
  if (!anchor) return startOffset

  for (const [tileIndex, tile] of screenSlices.entries()) {
    if (tile.axCorSag !== ann.sliceType) continue
    const plane = tilePlane(tile)
    if (!plane) continue
    const { mvp, ltwh, pn, pp } = plane
    if (!isOnSlice(anchor, pn, pp, computeTolerance(model, pn))) continue
    // A text box panned out of its tile is hidden (see projection): so are its handles.
    if (
      ann.shape?.type === 'text' &&
      !model._persistedAnnotationScreenShapes.some(
        (s) => s.id === ann.id && s.tileIndex === tileIndex,
      )
    )
      continue

    // Project control points to canvas using plane-aware depth
    const marks = ann.shape ? sel.controlPoints : boundsCorners(ann.polygons)
    const cpCanvas: [number, number][] = marks.map((cp) => {
      const mm = slice2DToMMOnPlane(cp, ann.sliceType, pn, pp)
      return projectMMToCanvas(mm, mvp, ltwh)
    })

    // Draw filled squares at each control point
    for (const [cx, cy] of cpCanvas) {
      const hs = handleSize
      fillVerts.push(cx - hs, cy - hs, 1, 1, 1, 0.9)
      fillVerts.push(cx + hs, cy - hs, 1, 1, 1, 0.9)
      fillVerts.push(cx + hs, cy + hs, 1, 1, 1, 0.9)
      fillVerts.push(cx - hs, cy + hs, 1, 1, 1, 0.9)
      fillIndices.push(offset, offset + 1, offset + 2)
      fillIndices.push(offset, offset + 2, offset + 3)
      offset += 4

      strokeLines.push(
        buildLine(cx - hs, cy - hs, cx + hs, cy - hs, 1, [0.2, 0.2, 0.2, 1]),
      )
      strokeLines.push(
        buildLine(cx + hs, cy - hs, cx + hs, cy + hs, 1, [0.2, 0.2, 0.2, 1]),
      )
      strokeLines.push(
        buildLine(cx + hs, cy + hs, cx - hs, cy + hs, 1, [0.2, 0.2, 0.2, 1]),
      )
      strokeLines.push(
        buildLine(cx - hs, cy + hs, cx - hs, cy - hs, 1, [0.2, 0.2, 0.2, 1]),
      )
    }
  }
  return offset
}

// The shapes on screen: the store (or an eraser's preview of it) plus a shape
// being drawn, minus those the host hides (annotationIsHidden).
function resolveAnnotations(model: NVModel) {
  const base = model._annotationErasePreview ?? model.annotations
  const all = model._annotationPreview
    ? [...base, model._annotationPreview]
    : base
  const isHidden = model.annotationIsHidden
  return isHidden ? all.filter((a) => !isHidden(a)) : all
}

export type Annotation3DRenderData = {
  vertices: Float32Array // (x_mm, y_mm, z_mm, r, g, b, a) per vertex = 28 bytes
  indices: Uint32Array
}

const _anchorSrc = vec4.fromValues(0, 0, 0, 1)
const _anchorTmp = vec4.create()

export function buildAnnotation3DRenderData(
  model: NVModel,
): Annotation3DRenderData | null {
  const annotations = resolveAnnotations(model)

  if (annotations.length === 0) return null
  const frac2mm = model.tex2mm
  const mm2tex = model.mm2tex

  // When the background volume is a chunked, exploded plan, shift each vertex by
  // the explode offset of the block that contains it (its un-exploded position),
  // so the vector geometry tracks its block as the volume explodes — the same
  // per-block offset the volume shader and the 3D crosshair use.
  const bgVol = model.volumes[0]
  const explode = bgVol && renderedExplode(bgVol)
  const explodePlan =
    bgVol?.chunkPlan && bgVol.matRAS && mm2tex && explode
      ? {
          plan: bgVol.chunkPlan,
          explode,
          matRAS: bgVol.matRAS,
        }
      : null

  const allVerts: number[] = []
  const allIndices: number[] = []
  let vertexOffset = 0

  for (const ann of annotations) {
    // Text is drawn on the 2D slices only.
    if (ann.shape?.type === 'text') continue
    const [fr, fg, fb, fa] = ann.style.fillColor

    // Compute plane equation for this annotation's slice to get correct depth
    let planeNormal: vec3 | null = null
    let planePoint: vec3 | null = null
    const anchor = annotationAnchorMM(ann)
    if (frac2mm && mm2tex && anchor) {
      _anchorSrc[0] = anchor[0]
      _anchorSrc[1] = anchor[1]
      _anchorSrc[2] = anchor[2]
      vec4.transformMat4(_anchorTmp, _anchorSrc, mm2tex)
      const depthDim = sliceTypeDim(ann.sliceType)
      const plane = slicePlaneEquation(
        frac2mm,
        ann.sliceType,
        _anchorTmp[depthDim],
      )
      if (plane) {
        planeNormal = plane.normal
        planePoint = plane.point
      }
    }

    for (const poly of ann.polygons) {
      const { vertices, indices } = triangulatePolygon(poly.outer, poly.holes)
      const nVerts = vertices.length / 2
      for (let i = 0; i < nVerts; i++) {
        const pt: AnnotationPoint = {
          x: vertices[i * 2] as number,
          y: vertices[i * 2 + 1] as number,
        }
        const mm =
          planeNormal && planePoint
            ? slice2DToMMOnPlane(pt, ann.sliceType, planeNormal, planePoint)
            : slice2DToMM(pt, ann.slicePosition, ann.sliceType)
        if (explodePlan && mm2tex) {
          // mm -> volume texture fraction -> per-block explode offset (mm).
          _anchorSrc[0] = mm[0]
          _anchorSrc[1] = mm[1]
          _anchorSrc[2] = mm[2]
          vec4.transformMat4(_anchorTmp, _anchorSrc, mm2tex)
          const off = explodeOffsetMMAtFrac(
            explodePlan.plan,
            explodePlan.explode,
            explodePlan.matRAS,
            [_anchorTmp[0], _anchorTmp[1], _anchorTmp[2]],
          )
          mm[0] += off[0]
          mm[1] += off[1]
          mm[2] += off[2]
        }
        allVerts.push(mm[0], mm[1], mm[2], fr, fg, fb, fa)
      }
      for (let i = 0; i < indices.length; i++) {
        allIndices.push((indices[i] as number) + vertexOffset)
      }
      vertexOffset += nVerts
    }
  }

  if (allVerts.length === 0) return null

  return {
    vertices: new Float32Array(allVerts),
    indices: new Uint32Array(allIndices),
  }
}

/** One decimal, or two digits of a size that would read 0. */
const sizeText = (v: number): string =>
  v && v < 0.05 ? String(Number(v.toPrecision(2))) : v.toFixed(1)

function formatAnnotationStats(
  stats: AnnotationStats,
  { scale: s, lengthUnit: lu, areaUnit }: AnnotationCalibration,
): string[] {
  // Integers exact (uint16 65535 must not read 65540); else 4 significant
  // digits so an SUV of 0.04 does not read 0.0.
  if (stats.value !== undefined) {
    const v = stats.value
    return [Number.isInteger(v) ? String(v) : String(Number(v.toPrecision(4)))]
  }
  if (stats.angle !== undefined) return [`${stats.angle.toFixed(1)}°`]
  if (stats.length !== undefined) {
    const len = sizeText(stats.length * s)
    // Bidirectional carries both axes: long (length) + short (shortLength).
    if (stats.shortLength !== undefined) {
      return [`L: ${len} ${lu}`, `W: ${sizeText(stats.shortLength * s)} ${lu}`]
    }
    return [`${len} ${lu}`]
  }
  return [
    `Area: ${sizeText(stats.area * s * s)} ${areaUnit}`,
    `Min: ${stats.min.toFixed(1)}  Max: ${stats.max.toFixed(1)}`,
    `Mean: ${stats.mean.toFixed(1)}  SD: ${stats.stdDev.toFixed(1)}`,
  ]
}

/** The two strokes of an arrow head at `end`, `size` px long. */
function arrowHead(
  start: AnnotationPoint,
  end: AnnotationPoint,
  size: number,
  line: (p: AnnotationPoint, q: AnnotationPoint) => void,
): void {
  const len = Math.hypot(end.x - start.x, end.y - start.y)
  if (len === 0) return
  const ux = (start.x - end.x) / len
  const uy = (start.y - end.y) / len
  const c = Math.cos(Math.PI / 7)
  const s = Math.sin(Math.PI / 7)
  for (const sign of [1, -1])
    line(end, {
      x: end.x + size * (ux * c - sign * uy * s),
      y: end.y + size * (uy * c + sign * ux * s),
    })
}

/** The polygons' bounding box [x0, y0, x1, y1]. */
function polygonBounds(
  polygons: readonly { outer: readonly AnnotationPoint[] }[],
): [number, number, number, number] {
  const b: [number, number, number, number] = [
    Infinity,
    Infinity,
    -Infinity,
    -Infinity,
  ]
  for (const { outer } of polygons)
    for (const p of outer) {
      b[0] = Math.min(b[0], p.x)
      b[1] = Math.min(b[1], p.y)
      b[2] = Math.max(b[2], p.x)
      b[3] = Math.max(b[3], p.y)
    }
  return b
}

/**
 * Whether a region (outer ring, then holes) meets `tile` [x0, y0, x1, y1]: an
 * edge touches it, or the region covers it (even-odd, so a hole does not). Not
 * bounding boxes, which can meet at a corner the region misses.
 */
function regionMeetsTile(
  rings: readonly AnnotationPoint[][],
  tile: [number, number, number, number],
): boolean {
  let covers = false
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++)
      if (
        segmentInBounds(
          ring[j] as AnnotationPoint,
          ring[i] as AnnotationPoint,
          tile,
        )
      )
        return true
    if (pointInRing({ x: tile[0], y: tile[1] }, ring)) covers = !covers
  }
  return covers
}

export function buildAnnotationRenderData(
  model: NVModel,
  screenSlices: SliceTile[],
  buildLine: BuildLineFn,
  font: RulerFont | undefined,
  dpr: number,
): AnnotationRenderData | null {
  const allFillVerts: number[] = []
  const allFillIndices: number[] = []
  const strokeLines: LineData[] = []
  const labels: GlyphBatch[] = []
  let vertexOffset = 0

  // projectAnnotationScreenShapes ran earlier this frame. With isAnnotationDrawn
  // off a host draws the shapes; the brush cursor and handles below still show.
  const shapes = model.ui.isAnnotationDrawn
    ? model._persistedAnnotationScreenShapes
    : []
  for (const shape of shapes) {
    const { polygons, style, label, textLabel } = shape
    if (textLabel && font) {
      const { text, rects } = buildTextLabel(textLabel)
      const batch = font.buildTextItems(text)
      // The backing rides on the batch: [x, y, w, h, radius, …, fill RGBA at 8].
      const back = rects[0]?.data
      if (back) {
        batch.backRect = Array.from(back.subarray(0, 4))
        batch.backRadius = back[4]
        batch.backColor = Array.from(back.subarray(8, 12))
      }
      if (batch.count > 0) labels.push(batch)
      continue
    }
    const [fr, fg, fb, fa] = style.fillColor
    const width = Math.max(1, style.strokeWidth * dpr)
    const stroke = style.strokeColor
    const line = (p: AnnotationPoint, q: AnnotationPoint) =>
      strokeLines.push(buildLine(p.x, p.y, q.x, q.y, width, stroke))
    // An open shape's polygon is its thin hit-test rectangle: drawn as centre
    // lines below, never filled (zoomed in, a fill shows as a wide band).
    if (shape.isClosed)
      for (const { outer, holes } of polygons) {
        const { vertices, indices } = triangulatePolygon(outer, holes)
        const nVerts = vertices.length / 2
        for (let i = 0; i < nVerts; i++) {
          allFillVerts.push(
            vertices[i * 2],
            vertices[i * 2 + 1],
            fr,
            fg,
            fb,
            fa,
          )
        }
        for (let i = 0; i < indices.length; i++) {
          allFillIndices.push(indices[i] + vertexOffset)
        }
        vertexOffset += nVerts
        for (const ring of [outer, ...holes])
          for (let i = 0; i < ring.length; i++)
            line(
              ring[i] as AnnotationPoint,
              ring[(i + 1) % ring.length] as AnnotationPoint,
            )
      }
    const { start, end } = shape
    if (!shape.isClosed && start && end) {
      if (shape.tool === 'measureLine' && shape.length !== undefined && font) {
        // A measured line is a graduated ruler in the shape's own colour; its
        // label (projectAnnotations) then carries only the free text.
        const [sr, sg, sb] = stroke
        const ruler = buildRulers(
          [
            {
              sx: start.x,
              sy: start.y,
              ex: end.x,
              ey: end.y,
              distance: shape.length,
            },
          ],
          {
            measureLineColor: stroke,
            measureTextColor: [sr, sg, sb, 1],
            rulerWidth: width,
            rulerTickWidth: model.ui.rulerTickWidth,
            rulerTickLength: model.ui.rulerTickLength,
            rulerTickGap: model.ui.rulerTickGap,
            rulerLabelStyle: model.ui.rulerLabelStyle,
            rulerFontSize: model.ui.rulerFontSize,
            isMeasureUnitsVisible: true,
          },
          font,
          buildLine,
          dpr,
          shape.unit,
        )
        strokeLines.push(...ruler.lines)
        labels.push(...ruler.labels)
      } else {
        line(start, end)
        if (shape.tool === 'arrow') arrowHead(start, end, 12 * dpr, line)
      }
      if (shape.start2 && shape.end2) line(shape.start2, shape.end2)
    }
    if (font && label) {
      const [sr, sg, sb] = stroke
      let at: AnnotationPoint = label
      const left = label.align === 'left'
      const [ax, ay] = label.anchor ?? [left ? 0 : 0.5, left ? 0.5 : 1]
      // An anchored (closed or bidirectional) label stays inside its tile while
      // its shape shows there (a bidirectional's either axis); panned out, it is
      // not drawn. Labels are not clipped per tile, so one could land on another.
      const t = screenSlices[shape.tileIndex ?? -1]?.leftTopWidthHeight
      const tile: [number, number, number, number] | null = t
        ? [t[0], t[1], t[0] + t[2], t[1] + t[3]]
        : null
      const { start2, end2 } = shape
      const along = model.ui.rulerLabelStyle === 'along'
      // The 'along' size is the ruler's own, so it survives a hidden UI font.
      let sizePx = along
        ? alongSizePx(model, font, dpr)
        : font.fontPx * BOXED_SCALE
      let scale = BOXED_SCALE
      const text = label.lines.join('\n')
      if (label.anchor && tile) {
        // Per piece: an erased ROI's pieces can flank the tile with none in it.
        const shown =
          start && end && start2 && end2
            ? segmentInBounds(start, end, tile) ||
              segmentInBounds(start2, end2, tile)
            : polygons.some(({ outer, holes }) =>
                regionMeetsTile([outer, ...holes], tile),
              )
        if (!shown) continue
        const w = font.measureText(text, 1, sizePx)
        const h = text.split('\n').length * sizePx * (along ? 1.3 : 1.2)
        // Room for the backing's padding (or 'along's outline and descenders).
        const pad = BACK_PADDING * sizePx
        // Larger than its tile: shrunk to fit, since a shift alone cannot.
        const fit = Math.min(
          1,
          (tile[2] - tile[0]) / (w + 2 * pad),
          (tile[3] - tile[1]) / (h + 2 * pad),
        )
        sizePx *= fit
        scale *= fit
        at = fitLabel(
          at.x,
          at.y,
          w * fit,
          h * fit,
          label.anchor,
          tile,
          pad * fit,
        )
      }
      if (along) {
        // uikit's labels: outlined and unboxed, sized and outlined like the
        // 'along' ruler text. Text is baseline-anchored, so each block is placed where
        // 'boxed' puts it: hanging below its anchor (ay 0), centred on it
        // (0.5), or ending at it (1).
        const lead = 1.3 * sizePx
        // Free text may hold its own breaks; layout draws one line per item.
        const rows = text.split('\n')
        const n = rows.length
        // Baselines for anchors 0, 0.5 and 1; a bidirectional label's
        // continuous anchor interpolates between them.
        const below = at.y + 0.8 * sizePx
        const centred = at.y + 0.35 * sizePx - ((n - 1) / 2) * lead
        const above = at.y - (n - 1) * lead
        const firstY =
          ay <= 0.5
            ? below + (centred - below) * 2 * ay
            : centred + (above - centred) * (2 * ay - 1)
        const batch = font.buildTextItems(
          rows.map((str, i) => ({
            str,
            x: at.x,
            y: firstY + i * lead,
            sizePx,
            align: ax,
            color: [sr, sg, sb, 1],
            outlineWidthPx: 2,
          })),
        )
        if (batch.count > 0) labels.push(batch)
        continue
      }
      labels.push(
        font.buildText(
          text,
          at.x,
          at.y,
          scale,
          [sr, sg, sb, 1],
          ax,
          ay,
          measureTextBack([sr, sg, sb]),
        ),
      )
    }
  }

  // Brush cursor circle
  buildBrushCursor(model, screenSlices, buildLine, strokeLines)

  // Selection handles for shape annotations
  buildSelectionHandles(
    model,
    screenSlices,
    buildLine,
    allFillVerts,
    allFillIndices,
    strokeLines,
    vertexOffset,
    dpr,
  )

  if (
    allFillVerts.length === 0 &&
    strokeLines.length === 0 &&
    labels.length === 0
  )
    return null

  return {
    fillVertices: new Float32Array(allFillVerts),
    fillIndices: new Uint32Array(allFillIndices),
    strokeLines,
    labels,
  }
}

// The size labels are drawn at: 'along' in px, 'boxed' times the font's.
const alongSizePx = (model: NVModel, font: { fontPx: number }, dpr: number) =>
  model.ui.rulerFontSize * dpr || font.fontPx
const BOXED_SCALE = 0.7

const textBack = (rgb: number[]) =>
  measureTextBack(rgb) as [number, number, number, number]

// A text annotation as a uikit label, styled like the other labels: what draws and picks it.
function textLabelStyle(
  model: NVModel,
  font: TextFont,
  dpr: number,
  scale: number,
  [r, g, b, a = 1]: readonly number[],
): TextLabelStyle {
  const along = model.ui.rulerLabelStyle === 'along'
  return {
    sizePx:
      (along ? alongSizePx(model, font, dpr) : BOXED_SCALE * font.fontPx) *
      scale,
    color: [r, g, b, a],
    outlineWidthPx: along ? 2 : 0,
    // Boxed: the backing the other labels get from measureTextBack (fades with the text).
    background: along ? [0, 0, 0, 0] : textBack([r, g, b, a]),
  }
}

// Line/arrow/bidirectional/angle are open paths, text is a label alone; every
// other tool is an area shape drawn closed.
const OPEN_ANNOTATION_TOOLS: ReadonlySet<AnnotationTool> = new Set([
  'line',
  'arrow',
  'measureLine',
  'bidirectional',
  'measureBidirectional',
  'measureAngle',
  'measureCobbAngle',
  'text',
])

/**
 * Free text above the stats lines. A measured line (measureLine) is drawn as a
 * graduated ruler that prints its own length, so its label is the text alone.
 */
function annotationLabelLines(
  ann: VectorAnnotation,
  cal: AnnotationCalibration,
): string[] {
  // Empty text shows a placeholder, so a text annotation stays visible and pickable.
  if (ann.shape?.type === 'text') return [textOf(ann)]
  const text = ann.text ? [ann.text] : []
  if (ann.shape?.type === 'measureLine' && ann.stats?.length !== undefined)
    return text
  return [...text, ...(ann.stats ? formatAnnotationStats(ann.stats, cal) : [])]
}

/**
 * Every visible annotation projected to canvas pixels, one shape per tile that
 * shows it (a mosaic or hero layout can show it in several, #116). The single
 * source of screen geometry and label anchors for both the built-in draw and
 * annotationScreenShapes.
 */
function projectAnnotations(
  model: NVModel,
  screenSlices: readonly SliceTile[],
  font?: TextFont,
  dpr = 1,
): AnnotationScreenShape[] {
  const shapes: AnnotationScreenShape[] = []
  const annotations = resolveAnnotations(model)
  if (annotations.length === 0) return shapes
  const { label, mm: unitMM } = displayUnit(model.getVolumes())
  const cal = model.annotationCalibration ?? {
    scale: 1 / unitMM,
    lengthUnit: label,
    areaUnit: `${label}²`,
  }
  const anchors = annotations.map(annotationAnchorMM)
  for (const [tileIndex, tile] of screenSlices.entries()) {
    const plane = tilePlane(tile)
    if (!plane) continue
    const { mvp, ltwh, pn, pp } = plane
    const tolerance = computeTolerance(model, pn)
    const project = (
      pt: AnnotationPoint,
      sliceType: number,
    ): AnnotationPoint => {
      const mm = slice2DToMMOnPlane(pt, sliceType, pn, pp)
      const [x, y] = projectMMToCanvas(mm, mvp, ltwh)
      return { x, y }
    }
    for (let i = 0; i < annotations.length; i++) {
      const ann = annotations[i] as VectorAnnotation
      if (ann.sliceType !== tile.axCorSag) continue
      const anchor = anchors[i]
      if (!anchor || !isOnSlice(anchor, pn, pp, tolerance)) continue
      const polygons = ann.polygons.map((poly) => ({
        outer: poly.outer.map((pt) => project(pt, ann.sliceType)),
        holes: poly.holes.map((h) => h.map((pt) => project(pt, ann.sliceType))),
      }))
      const tool = ann.shape?.type ?? 'freehand'
      const shape: AnnotationScreenShape = {
        id: ann.id,
        tileIndex,
        tool,
        outer: polygons[0]?.outer ?? [],
        holes: polygons[0]?.holes ?? [],
        polygons,
        isClosed: !OPEN_ANNOTATION_TOOLS.has(tool),
        style: ann.style,
      }
      if (ann.shape) {
        shape.start = project(ann.shape.start, ann.sliceType)
        shape.end = project(ann.shape.end, ann.sliceType)
        if (ann.shape.start2 && ann.shape.end2) {
          shape.start2 = project(ann.shape.start2, ann.sliceType)
          shape.end2 = project(ann.shape.end2, ann.sliceType)
        }
      }
      const isMeasureLine =
        ann.shape?.type === 'measureLine' && ann.stats?.length !== undefined
      if (isMeasureLine) {
        shape.length = (ann.stats?.length ?? 0) * cal.scale
        shape.unit = cal.lengthUnit
      }
      const lines = annotationLabelLines(ann, cal)
      if (shape.isClosed && lines.length > 0) {
        // Hangs below the outline's box (freehand included).
        const [x0, , x1, y1] = polygonBounds(polygons)
        shape.label = {
          lines,
          x: (x0 + x1) / 2,
          y: y1 + 4 * dpr,
          align: 'center',
          anchor: [0.5, 0],
        }
      } else if (ann.shape && shape.start && shape.end && lines.length > 0) {
        if (isMeasureLine) {
          const mid = project(
            {
              x: (ann.shape.start.x + ann.shape.end.x) / 2,
              y: (ann.shape.start.y + ann.shape.end.y) / 2,
            },
            ann.sliceType,
          )
          shape.label = { lines, x: mid.x, y: mid.y - 8, align: 'center' }
        } else if (ann.shape.type === 'text') {
          const metrics = font?.metrics
          const [tx, ty, tw, th] = ltwh
          // Panned out of its tile: neither drawn nor picked, not pinned to the edge.
          if (!isInTile(shape.end.x, shape.end.y, ltwh)) {
            shape.polygons = []
            shape.outer = []
            shape.holes = []
          } else if (font && metrics) {
            let style = textLabelStyle(
              model,
              font,
              dpr,
              textScaleOf(ann),
              ann.style.strokeColor,
            )
            const joined = lines.join('\n')
            // No visible glyph of it in the UI atlas (e.g. CJK, spaces): nothing would draw, so show the placeholder.
            const text = [...joined].some(
              (c) => c.trim() && metrics.glyphs.has(c),
            )
              ? joined
              : 'Text'
            const spec = { id: ann.id, ...shape.end, text }
            let l = layoutTextLabel(spec, style, metrics)
            // Larger than its tile: shrunk to fit, since a shift alone cannot.
            const shrink = Math.min(1, tw / l.width, th / l.height)
            if (shrink < 1) {
              style = {
                ...style,
                sizePx: style.sizePx * shrink,
                outlineWidthPx: style.outlineWidthPx * shrink,
              }
              l = layoutTextLabel(spec, style, metrics)
            }
            // Kept inside its tile, as drawn and picked: a box overflowing a
            // neighbour tile would sit over another plane's slice.
            const fit = fitLabel(
              l.x,
              l.y,
              l.width,
              l.height,
              [0, 0],
              [tx, ty, tx + tw, ty + th],
            )
            if (fit.x !== l.x || fit.y !== l.y)
              l = layoutTextLabel(
                { ...spec, x: spec.x + fit.x - l.x, y: spec.y + fit.y - l.y },
                style,
                metrics,
              )
            const outer = [
              { x: l.x, y: l.y },
              { x: l.x + l.width, y: l.y },
              { x: l.x + l.width, y: l.y + l.height },
              { x: l.x, y: l.y + l.height },
            ]
            shape.textLabel = l
            shape.polygons = [{ outer, holes: [] }]
            shape.outer = outer
            shape.holes = []
          }
        } else if (ann.shape.type === 'arrow') {
          // Anchor the arrow's label just beyond its start (the tail), offset
          // backward (away from the arrowhead) so it does not cover the start.
          const { start: s, end: e } = shape
          const dx = s.x - e.x
          const dy = s.y - e.y
          const len = Math.hypot(dx, dy) || 1
          const off = 22
          shape.label = {
            lines,
            x: s.x + (dx / len) * off,
            y: s.y + (dy / len) * off,
            align: 'center',
          }
        } else if (
          (tool === 'measureBidirectional' || tool === 'bidirectional') &&
          ann.shape.start2 &&
          ann.shape.end2
        ) {
          // Chosen in the slice's own mm, then projected: Float32 projection
          // noise cannot flip the choice on a pan.
          const { cross, dir } = bidirectionalLabelDir(
            ann.shape.start,
            ann.shape.end,
            ann.shape.start2,
            ann.shape.end2,
          )
          const at = labelAway(
            project(cross, ann.sliceType),
            project({ x: cross.x + dir.x, y: cross.y + dir.y }, ann.sliceType),
            8 * dpr,
          )
          shape.label = { lines, ...at, align: 'left' }
        } else {
          const right = project(
            {
              x: Math.max(ann.shape.start.x, ann.shape.end.x),
              y: (ann.shape.start.y + ann.shape.end.y) / 2,
            },
            ann.sliceType,
          )
          shape.label = { lines, x: right.x + 6, y: right.y, align: 'left' }
        }
      }
      shapes.push(shape)
    }
  }
  return shapes
}

/**
 * Project the annotations for this frame into
 * `model._persistedAnnotationScreenShapes`: what the built-in draw renders,
 * what pickAnnotation hit-tests, and NVControlBase.annotationScreenShapes.
 */
export function projectAnnotationScreenShapes(
  model: NVModel,
  screenSlices: SliceTile[],
  font?: TextFont,
  dpr = 1,
): void {
  // An annotation without polygons has nothing to draw or pick.
  model._persistedAnnotationScreenShapes = projectAnnotations(
    model,
    screenSlices,
    font,
    dpr,
  ).filter((s) => s.polygons.length > 0)
}
