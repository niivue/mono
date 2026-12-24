import { mat4, vec3 } from 'gl-matrix'
import * as NVShapes from '@/mesh/NVShapes'
import { generateNormals } from '@/mesh/normals'
import { packColor, packVertices } from '@/mesh/vertexFormat'
import * as NVConstants from '@/NVConstants'
import type NVModel from '@/NVModel'
import { getAxisColor } from './crosshairColor'
import {
  applyCrosshairOffset,
  crosshairExplodeOffsetForModel,
} from './crosshairExplode'

const CYLINDER_SIDES = 20
const CYLINDER_ENDCAPS = true
export const VERTS_PER_CYLINDER =
  (CYLINDER_SIDES + 1) * 2 + 2 + (CYLINDER_SIDES + 1) * 2

// Pre-computed index buffer (same topology for all cylinders)
let cachedIndices: Uint32Array | null = null

export function getCylinderIndices(): Uint32Array {
  if (cachedIndices) return cachedIndices
  const dummy = NVShapes.createCylinder(
    [0, 0, 0],
    [1, 0, 0],
    1,
    [1, 1, 1, 1],
    CYLINDER_SIDES,
    CYLINDER_ENDCAPS,
  )
  cachedIndices = new Uint32Array(dummy.indices)
  return cachedIndices
}

/**
 * Distinct crosshair thicknesses a single frame can hold on the GPU.
 *
 * The crosshair is one set of cylinders reused by every tile, so a per-tile
 * radius needs a per-tile copy of the geometry. WebGPU cannot rewrite one
 * buffer between draws inside a frame (queue writes all land before the
 * submit), so it keeps this many slots in a single buffer and selects one per
 * draw. Ordinary layouts draw the crosshair on at most four tiles; a layout
 * with more than this many 2D tiles reuses the last slot, which is no worse
 * than the single shared radius this replaced.
 */
export const MAX_CROSSHAIR_TILES = 16

function buildVertexData(
  start: vec3,
  end: vec3,
  radius: number,
  colorPacked: number,
): ArrayBuffer {
  const cylData = NVShapes.createCylinder(
    Array.from(start) as number[],
    Array.from(end) as number[],
    radius,
    [1, 1, 1, 1],
    CYLINDER_SIDES,
    CYLINDER_ENDCAPS,
  )
  const positions = new Float32Array(cylData.positions)
  const normals = generateNormals(positions, new Uint32Array(cylData.indices))
  return packVertices(positions, normals, colorPacked)
}

/** Largest crosshair gap, as a fraction of the scene's longest side. */
const MAX_GAP_FRACTION = 0.1

export function calculateCrosshairSegments(
  extentsMin: ArrayLike<number>,
  extentsMax: ArrayLike<number>,
  crosshairPos: ArrayLike<number>,
  gap: number,
): [vec3, vec3][] {
  const center = vec3.create()
  const lo = vec3.create()
  const hi = vec3.create()
  // The gap is in world units: uncapped, the default hides every arm on a
  // volume smaller than it, such as a protein map.
  const span = Math.max(
    ...[0, 1, 2].map((i) => Math.abs(extentsMax[i] - extentsMin[i])),
  )
  const halfGap = Math.min(gap, span * MAX_GAP_FRACTION) / 2
  for (let i = 0; i < 3; i++) {
    center[i] =
      extentsMin[i] + crosshairPos[i] * (extentsMax[i] - extentsMin[i])
    // A crosshair past the extents (on a slide plane reaching beyond them)
    // stretches its arms to reach it; no arm runs backward.
    lo[i] = Math.min(extentsMin[i], center[i] - halfGap)
    hi[i] = Math.max(extentsMax[i], center[i] + halfGap)
  }
  return [
    // X axis
    [
      vec3.fromValues(lo[0], center[1], center[2]),
      vec3.fromValues(center[0] - halfGap, center[1], center[2]),
    ],
    [
      vec3.fromValues(center[0] + halfGap, center[1], center[2]),
      vec3.fromValues(hi[0], center[1], center[2]),
    ],
    // Y axis
    [
      vec3.fromValues(center[0], lo[1], center[2]),
      vec3.fromValues(center[0], center[1] - halfGap, center[2]),
    ],
    [
      vec3.fromValues(center[0], center[1] + halfGap, center[2]),
      vec3.fromValues(center[0], hi[1], center[2]),
    ],
    // Z axis
    [
      vec3.fromValues(center[0], center[1], lo[2]),
      vec3.fromValues(center[0], center[1], center[2] - halfGap),
    ],
    [
      vec3.fromValues(center[0], center[1], center[2] + halfGap),
      vec3.fromValues(center[0], center[1], hi[2]),
    ],
  ]
}

// Enough to win depth ties. An arm that crosses a tilted slice stays in front
// of it for only 10% of its radius / sin(tilt) longer.
const DEPTH_NUDGE = 0.1
// The least nudge, relative to the depth translation: the shader's float32
// sum cancels a large translation (a volume far from the origin), so a smaller
// one rounds away. 2^-21 is 4 float32 ULPs and 8 depth24 steps.
const DEPTH_FLOOR = 2 ** -21

/**
 * The MVP for drawing a tile's crosshair, for every pass that draws it. A 2D
 * tile's arms are centered on the slice. Where a thin arm falls between pixels,
 * only its edge is drawn, at the slice's own depth, and the slice can hide it.
 * This moves the arms toward the viewer by a fraction of their radius. Render
 * tiles have no such tie.
 */
export function crosshairMvp(
  mvp: mat4,
  sliceType: number,
  radiusMM: number,
): mat4 {
  // A zero radius draws no crosshair
  if (sliceType === NVConstants.SLICE_TYPE.RENDER || radiusMM === 0) return mvp
  const out = mat4.clone(mvp)
  // Row 2 is clip depth, which 2D tiles' orthographic camera scales per mm
  out[14] -= Math.max(
    DEPTH_NUDGE * radiusMM * Math.hypot(mvp[2], mvp[6], mvp[10]),
    DEPTH_FLOOR * Math.max(1, Math.abs(mvp[14])),
  )
  return out
}

export function shouldCullCylinder(cylIdx: number, sliceType: number): boolean {
  const axisIndex = Math.floor(cylIdx / 2)
  if (sliceType === NVConstants.SLICE_TYPE.AXIAL && axisIndex === 2) return true
  if (sliceType === NVConstants.SLICE_TYPE.CORONAL && axisIndex === 1)
    return true
  if (sliceType === NVConstants.SLICE_TYPE.SAGITTAL && axisIndex === 0)
    return true
  return false
}

/**
 * A 2D slice of an oblique volume tilts across the crosshair arms and hides the
 * parts behind it. Those parts are redrawn this faintly, as NiiVue 0.x did, so
 * each arm stays whole while the solid and faint halves still show the tilt.
 */
export const HIDDEN_ARM_ALPHA = 0.15

/**
 * Opacity for redrawing the arms a slice or the volume render hides, or 0 for
 * none. Render tiles always show them faintly, as NiiVue 0.x did; a 2D slice
 * hides arms only when an oblique base volume (`obliqueAngle` > 0) tilts it.
 * Mesh x-ray already redraws hidden arms after the meshes, so this applies
 * only while it is off.
 */
export function hiddenArmAlpha(
  meshXRay: number,
  sliceType: number,
  obliqueAngle: number,
): number {
  if (meshXRay > 0) return 0
  if (sliceType === NVConstants.SLICE_TYPE.RENDER || obliqueAngle > 0)
    return HIDDEN_ARM_ALPHA
  return 0
}

// radius(1) + axisColors(3) + 6 segments * 2 endpoints * 3 coords(36) + offset(3)
const GEOMETRY_KEY_LEN = 43

/**
 * Per-slot cache of the last uploaded crosshair cylinder geometry. Skips
 * redundant vertex builds and GPU uploads when nothing changed.
 */
export class CrosshairGeometryCache {
  private readonly _keys: Float64Array[]

  constructor(slots = 1) {
    this._keys = Array.from({ length: slots }, () =>
      new Float64Array(GEOMETRY_KEY_LEN).fill(Number.NaN),
    )
  }

  reset(): void {
    for (const key of this._keys) key.fill(Number.NaN)
  }

  /**
   * If `slot`'s geometry differs from `model`/`radiusMM`, builds all 6 cylinder
   * vertex buffers and hands each to `upload(index, vertexData)`.
   */
  update(
    model: NVModel,
    radiusMM: number,
    slot: number,
    upload: (index: number, vertexData: ArrayBuffer) => void,
  ): boolean {
    const { extentsMin, extentsMax, scene, ui } = model
    const segments = calculateCrosshairSegments(
      extentsMin,
      extentsMax,
      scene.crosshairPos,
      ui.crosshairGap,
    )
    const off = crosshairExplodeOffsetForModel(model)
    const axisColors = [0, 1, 2].map((axis) =>
      packColor(
        getAxisColor(axis, ui.crosshairColor, ui.crosshairColorPerAxis),
      ),
    )
    const key = this._keys[Math.min(Math.max(0, slot), this._keys.length - 1)]
    let k = 0
    let changed = false
    const put = (v: number): void => {
      if (key[k] !== v) changed = true
      key[k++] = v
    }
    put(radiusMM)
    put(axisColors[0])
    put(axisColors[1])
    put(axisColors[2])
    for (const seg of segments) {
      for (const pt of seg) {
        put(pt[0])
        put(pt[1])
        put(pt[2])
      }
    }
    put(off[0])
    put(off[1])
    put(off[2])
    if (!changed) return false
    for (let i = 0; i < 6; i++) {
      const seg = segments[i]
      const start = applyCrosshairOffset(seg[0], off)
      const end = applyCrosshairOffset(seg[1], off)
      upload(i, buildVertexData(start, end, radiusMM, axisColors[i >> 1]))
    }
    return true
  }
}
