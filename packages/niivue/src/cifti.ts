import { fileLabelLut } from './cmap/NVCmaps'
import { createLayer } from './mesh/layers'
import type { NVImage, NVMeshLayer } from './NVTypes'
import { parseCifti } from './volume/cifti'
import { nii2volume } from './volume/NVVolume'
import { read } from './volume/readers/nii'

/** Dense CIFTI data. Map indices are zero-based. */
export interface Cifti {
  frames: number
  mapNames: string[]
  series: { start: number; step: number; unit: string } | null
  /** A single map on a matching surface, e.g. CortexLeft. */
  surface(structure: string, vertexCount: number, frame?: number): NVMeshLayer
  /** A single map on the XML voxel grid, or null for surface-only data. */
  volume(frame?: number): NVImage | null
}

/** Decode once and extract matching maps without expanding a time series into a 4D grid. */
export async function readCifti(buffer: ArrayBuffer): Promise<Cifti> {
  const { hdr, img } = await read(buffer)
  const dense = parseCifti(hdr, img)
  const { frames, mapNames, series } = dense
  return {
    frames,
    mapNames,
    series,
    surface(structure, vertexCount, frame = 0) {
      const { values, labelTable } = dense.surface(
        structure,
        vertexCount,
        frame,
        1,
      )
      return createLayer(values, vertexCount, {
        name: mapNames[frame],
        colormapLabel: labelTable && fileLabelLut(labelTable),
      })
    },
    volume(frame = 0) {
      const v = dense.volume(frame, 1)
      return (
        v && nii2volume(v.hdr, v.img, mapNames[frame], Infinity, v.labelTable)
      )
    },
  }
}
