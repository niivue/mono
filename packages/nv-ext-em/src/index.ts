/**
 * @niivue/nv-ext-em
 *
 * Electron microscopy formats for NiiVue. Call `registerEmLoaders(nv)` once,
 * then open files as usual.
 */
import type { NiiVue } from '@niivue/niivue'
import { dmImageCount, readDm } from './dm'
import { type EmImage, emImageToNifti } from './emImage'
import { inflateMrc, isMrcImageStack, type MrcKind, readMrc } from './mrc'

// biome-ignore lint/performance/noBarrelFile: package entry point
export { dmImageCount, readDm } from './dm'
export { type EmImage, emImageToNifti } from './emImage'
export { inflateMrc, type MrcKind, readMrc } from './mrc'
export { naturalOrder, type StackOptions, stackSlices } from './stack'

function toNifti(image: EmImage, inPlace = false): ArrayBuffer {
  if (!image.isCalibrated)
    console.warn(
      'The file states no pixel size: coordinates and lengths count pixels.',
    )
  return emImageToNifti(image, inPlace)
}

/**
 * The header cannot be trusted to tell a volume from a series of images, so
 * the extension decides.
 */
const MRC_EXTENSIONS: Record<string, MrcKind> = {
  mrc: 'volume',
  map: 'volume',
  ccp4: 'volume',
  rec: 'volume',
  mrcs: 'frames',
  st: 'frames',
  ali: 'frames',
}

/**
 * Teach NiiVue to open Gatan files (`.dm3`, `.dm4`) and MRC files (`.mrc`,
 * `.map`, `.ccp4`, `.rec`, `.mrcs`, `.st`, `.ali`), the latter gzipped or not.
 * Applies to every viewer on the page and replaces any other loader for these
 * extensions.
 */
export function registerEmLoaders(nv: Pick<NiiVue, 'useLoader'>): void {
  for (const [ext, kind] of Object.entries(MRC_EXTENSIONS)) {
    nv.useLoader(
      async (buffer) => {
        const bytes = await inflateMrc(buffer)
        if (ext === 'mrc' && isMrcImageStack(bytes))
          console.warn(
            'MRC header marks an image stack; shown as a volume. Name the file .mrcs to see its images one by one.',
          )
        return toNifti(readMrc(bytes, kind), bytes !== buffer)
      },
      ext,
      'nii',
    )
  }
  for (const ext of ['dm3', 'dm4']) {
    nv.useLoader(
      async (buffer) => {
        const count = dmImageCount(buffer)
        if (count > 1)
          console.warn(
            `DM file holds ${count} images; showing the first. Use readDm for the others.`,
          )
        return toNifti(readDm(buffer))
      },
      ext,
      'nii',
    )
  }
}
