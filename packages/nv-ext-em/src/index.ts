/**
 * @niivue/nv-ext-em
 *
 * Electron microscopy formats for NiiVue. Call `registerEmLoaders(nv)` once,
 * then open files as usual.
 */
import { dmImageCount, readDm } from './dm'
import { emImageToNifti } from './emImage'
import { inflateMrc, isMrcImageStack, type MrcKind, readMrc } from './mrc'

// biome-ignore lint/performance/noBarrelFile: package entry point
export { dmImageCount, readDm } from './dm'
export { type EmImage, type EmVoxels, emImageToNifti } from './emImage'
export { inflateMrc, type MrcKind, readMrc } from './mrc'
export { naturalOrder, type StackOptions, stackSlices } from './stack'

const UNCALIBRATED =
  'The file states no pixel size: coordinates and lengths count pixels.'

type Converter = (buffer: ArrayBuffer) => Promise<ArrayBuffer>

/** The part of a NiiVue controller {@link registerEmLoaders} needs. */
export interface LoaderHost {
  useLoader(converter: Converter, fromExt: string, toExt: string): void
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
export function registerEmLoaders(nv: LoaderHost): void {
  for (const [ext, kind] of Object.entries(MRC_EXTENSIONS)) {
    nv.useLoader(
      async (buffer) => {
        const bytes = await inflateMrc(buffer)
        if (ext === 'mrc' && isMrcImageStack(bytes))
          console.warn(
            'MRC header marks an image stack; shown as a volume. Name the file .mrcs to see its images one by one.',
          )
        const image = readMrc(bytes, kind)
        if (!image.isCalibrated) console.warn(UNCALIBRATED)
        return emImageToNifti(image)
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
        const image = readDm(buffer)
        if (!image.isCalibrated) console.warn(UNCALIBRATED)
        return emImageToNifti(image)
      },
      ext,
      'nii',
    )
  }
}
