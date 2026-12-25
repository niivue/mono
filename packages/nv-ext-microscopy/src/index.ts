/**
 * @niivue/nv-ext-microscopy
 *
 * Microscope file formats for NiiVue. A file can hold several images, each
 * with channels and time points: list them with `openMicroscopy`, load one with
 * `loadMicroscopyVolumes`.
 */
import type { ImageFromUrlOptions } from '@niivue/niivue'
import type { Plate, PlateField, PlateWell } from './plate'
import {
  type MicroscopyImage,
  type MicroscopyLoadOptions,
  volumesFrom,
} from './volumes'

export type {
  MicroscopyImage,
  MicroscopyLoadOptions,
  Plate,
  PlateField,
  PlateWell,
}

/**
 * List the images in an ND2, CZI, LIF, LOF or OIR file (a URL, or a local file,
 * which is read in parts) without reading pixels.
 *
 * A long OIR recording goes on in files without an extension: `name.oir`, then
 * `name_00001`, `name_00002`... Pass the local files of its folder as `beside`
 * to find them.
 */
export async function openMicroscopy(
  source: string | Blob,
  beside?: Iterable<File>,
): Promise<MicroscopyImage[]> {
  let file = source
  if (typeof file === 'string') {
    const response = await fetch(file)
    if (!response.ok) throw new Error(`${file} returned ${response.status}`)
    file = await response.blob()
  }
  const magic = new TextDecoder('latin1').decode(
    await file.slice(0, 16).arrayBuffer(),
  )
  // One chunk per format, loaded when a file needs it.
  if (magic.startsWith('ZISRAWFILE'))
    return (await import('./czi')).openCzi(file)
  if (magic === 'OLYMPUSRAWFORMAT')
    return (await import('./oir')).openOir(file, beside)
  if (magic.startsWith('p\0\0\0') && magic[8] === '*')
    return (await import('./lif')).openLif(file)
  if (magic.startsWith('\xda\xce\xbe\x0a') || magic.startsWith('\0\0\0\x0c'))
    return (await import('./nd2')).openNd2(file)
  throw new Error('Not an ND2, CZI, LIF, LOF or OIR file')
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

/**
 * The wells and fields of a multi-well plate, from its index: Opera Phenix,
 * Yokogawa or ImageXpress (which states sizes only in its TIFFs: one or two
 * per channel are opened). Give it the files of the plate's folder or,
 * for the first two, the URL of `Index.idx.xml` (`Index.xml` from Harmony 6
 * and 7) or `MeasurementData.mlf`. Then
 * `loadMicroscopyVolumes(field.images, { image })`.
 */
export async function openPlate(
  source: string | Iterable<File>,
): Promise<Plate> {
  return (await import('./plate')).readPlate(source)
}
