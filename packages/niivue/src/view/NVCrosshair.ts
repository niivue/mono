import { type mat4, vec3 } from 'gl-matrix'
import * as NVShapes from '@/mesh/NVShapes'
import { generateNormals } from '@/mesh/normals'
import { packVertices } from '@/mesh/vertexFormat'
import * as NVConstants from '@/NVConstants'
import type NVModel from '@/NVModel'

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

export function buildVertexData(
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

export function calculateCrosshairSegments(
  extentsMin: ArrayLike<number>,
  extentsMax: ArrayLike<number>,
  crosshairPos: ArrayLike<number>,
  gap: number,
): [vec3, vec3][] {
  const center = vec3.create()
  const lo = vec3.create()
  const hi = vec3.create()
  const halfGap = gap / 2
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

/**
 * {@link calculateCrosshairSegments} along the voxel axes of a volume, ending
 * at the faces of its grid. In an image-space tile, the two arms in the slice
 * show where the other planes cut it.
 */
export function calculateVoxelCrosshairSegments(
  tex2mm: mat4,
  mm2tex: mat4,
  crosshairMM: vec3,
  gap: number,
): [vec3, vec3][] {
  const frac = vec3.transformMat4(vec3.create(), crosshairMM, mm2tex)
  const halfGap = gap / 2
  return [0, 1, 2].flatMap((axis): [vec3, vec3][] => {
    const i = axis * 4
    const dir = vec3.fromValues(tex2mm[i], tex2mm[i + 1], tex2mm[i + 2])
    const length = vec3.length(dir)
    vec3.normalize(dir, dir)
    const at = (mm: number) =>
      vec3.scaleAndAdd(vec3.create(), crosshairMM, dir, mm)
    // As above, no arm runs backward when the crosshair is off the grid
    const lo = Math.min(-frac[axis] * length, -halfGap)
    const hi = Math.max((1 - frac[axis]) * length, halfGap)
    return [
      [at(lo), at(-halfGap)],
      [at(halfGap), at(hi)],
    ]
  })
}

/** The arms to draw on a tile: along voxel axes in image space, else world axes. */
export function crosshairSegments(
  model: NVModel,
  isImageSpace: boolean,
): [vec3, vec3][] {
  const { extentsMin, extentsMax, scene, ui, tex2mm, mm2tex } = model
  if (isImageSpace && tex2mm && mm2tex) {
    const mm = vec3.clone(model.scene2mm(scene.crosshairPos) as vec3)
    return calculateVoxelCrosshairSegments(tex2mm, mm2tex, mm, ui.crosshairGap)
  }
  return calculateCrosshairSegments(
    extentsMin,
    extentsMax,
    scene.crosshairPos,
    ui.crosshairGap,
  )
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
const HIDDEN_ARM_ALPHA = 0.15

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
