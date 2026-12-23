/**
 * @niivue/nv-ext-microscopy
 *
 * Microscope file formats for NiiVue. A file can hold several images, each
 * with channels and time points: list them with `openMicroscopy`, load one with
 * `loadMicroscopyVolumes`.
 */
import type { ImageFromUrlOptions } from '@niivue/niivue'
import {
  type MicroscopyImage,
  type MicroscopyLoadOptions,
  volumesFrom,
} from './volumes'

export type { MicroscopyImage, MicroscopyLoadOptions }

/**
 * List the images in an ND2 file (a URL, or a local file, which is read in
 * parts) without reading pixels.
 */
export async function openMicroscopy(
  source: string | Blob,
): Promise<MicroscopyImage[]> {
  let file = source
  if (typeof file === 'string') {
    const response = await fetch(file)
    if (!response.ok) throw new Error(`${file} returned ${response.status}`)
    file = await response.blob()
  }
  const { openNd2 } = await import('./nd2')
  return openNd2(file)
}

/**
 * One volume per channel of one image, for `nv.loadVolumes`. Give it what
 * `openMicroscopy` returned to avoid opening the file twice.
 */
export async function loadMicroscopyVolumes(
  source: string | Blob | MicroscopyImage[],
  options: MicroscopyLoadOptions = {},
): Promise<ImageFromUrlOptions[]> {
  const images = Array.isArray(source) ? source : await openMicroscopy(source)
  return volumesFrom(images, options)
}
