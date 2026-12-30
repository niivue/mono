import * as NVTransforms from '@/math/NVTransforms'
import { isPaqd } from '@/NVConstants'
import type {
  LUT,
  NiiVueMeshSample,
  NiiVueVolumeSample,
  NVImage,
  NVMesh as NVMeshType,
} from '@/NVTypes'
import { getVoxelRGBA, getVoxelValue, shownFrame } from '@/volume/utils'

type Point = [number, number, number]

/** The name of a label in a table indexed from `lut.min`. */
export function labelName(lut: LUT | null | undefined, index: number) {
  const name = lut?.labels?.[index - (lut.min ?? 0)]
  // makeLabelLut fills the gaps of a sparse table with '?'.
  return name === '?' ? undefined : name
}

/** A streamed volume read from its coarse floor at `vox`, not a brick. */
export function isApproximate(vol: NVImage, vox: ArrayLike<number>): boolean {
  return !vol.img && vol.voxelValue?.(vox[0], vox[1], vox[2]).exact === false
}

/** The atlas label at a voxel whose value is `value`; a PAQD volume's likeliest. */
function volumeLabel(
  vol: NVImage,
  vox: ArrayLike<number>,
  value: number,
): string | undefined {
  const lut = vol.colormapLabel
  if (!isPaqd(vol.hdr)) return labelName(lut, Math.round(value))
  const raw = getVoxelRGBA(vol, vox[0], vox[1], vox[2])
  if (raw[2] <= 2 || !lut?.labels) return undefined
  return labelName(lut, raw[0]) ?? `label(${raw[0]})`
}

const finiteOrNull = (value: number): number | null =>
  Number.isFinite(value) ? value : null

/** One sample per volume at a point in mm, from the voxels already in memory. */
export function sampleVolumes(
  volumes: readonly NVImage[],
  mm: Point,
): NiiVueVolumeSample[] {
  return volumes.map((vol, index): NiiVueVolumeSample => {
    const [i, j, k] = NVTransforms.mm2vox(vol, mm)
    const vox: Point = [i, j, k]
    const at = {
      index,
      id: vol.id,
      name: vol.name,
      frame: shownFrame(vol),
      vox,
    }
    if (!vox.every((v, d) => v >= 0 && v < (vol.dimsRAS?.[d + 1] ?? 0)))
      return { ...at, value: null, outside: true }
    const frame = vol.frame4D ?? 0
    // getVoxelValue reads 0 where it has no data.
    const isLoaded = vol.img
      ? vol.img.length >= (frame + 1) * vol.nVox3D
      : vol.voxelValue !== undefined
    const value = isLoaded
      ? finiteOrNull(getVoxelValue(vol, i, j, k, frame))
      : null
    if (value === null) return { ...at, value }
    return {
      ...at,
      value,
      label: volumeLabel(vol, vox, value),
      approximate: isApproximate(vol, vox) || undefined,
    }
  })
}

/** The vertex nearest a point in mm on each triangulated mesh, with its layers' values. */
export function sampleMeshes(
  meshes: readonly NVMeshType[],
  [x, y, z]: Point,
): NiiVueMeshSample[] {
  return meshes.flatMap((mesh, index): NiiVueMeshSample | [] => {
    if (mesh.kind !== 'mesh') return []
    const { positions } = mesh
    let nearest = -1
    let nearestSq = Infinity
    // ponytail: linear scan per mesh; a cached spatial index if callers sample continuously.
    for (let i = 0; i < positions.length; i += 3) {
      const dx = positions[i] - x
      const dy = positions[i + 1] - y
      const dz = positions[i + 2] - z
      const sq = dx * dx + dy * dy + dz * dz
      if (sq < nearestSq) {
        nearestSq = sq
        nearest = i
      }
    }
    if (nearest < 0) return []
    const vertex = nearest / 3
    const nVert = positions.length / 3
    return {
      index,
      name: mesh.name,
      vertex,
      position: [
        positions[nearest],
        positions[nearest + 1],
        positions[nearest + 2],
      ],
      distanceMM: Math.sqrt(nearestSq),
      layers: mesh.layers.map((layer, layerIndex) => {
        const value = layer.values[layer.frame4D * nVert + vertex]
        return {
          index: layerIndex,
          name: layer.name,
          frame: layer.frame4D,
          value: finiteOrNull(value),
          label: labelName(layer.colormapLabel, Math.round(value)),
        }
      }),
    }
  })
}
