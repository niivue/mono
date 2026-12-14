/** The DICOM-WSI fixtures (fixtures/dicom-wsi/make_fixtures.py), read as Files. */

import type { NVSlideManifest, NVSlideTileManifest } from '@niivue/niivue'

export const DICOM_WSI = `${import.meta.dir}/../../fixtures/dicom-wsi`

/** The named fixtures; lastModified fixed so index keys stay the same run to run. */
export const dicomFiles = (...names: string[]) =>
  Promise.all(
    names.map(
      async (n) =>
        new File([await Bun.file(`${DICOM_WSI}/${n}`).arrayBuffer()], n, {
          lastModified: 1,
        }),
    ),
  )

/** The label a fixture frame carries in its JPEG comment: FF D8 FF FE <len> <label> FF D9. */
export const frameLabel = (b: Uint8Array) =>
  new TextDecoder().decode(b.subarray(6, -2)).trim()

/** A manifest's first level and its first tile. */
export const firstTile = (m: NVSlideManifest) => {
  const level = m.levels[0]
  const tile = level?.tiles.find((t): t is NVSlideTileManifest => !!t)
  if (!level || !tile) throw new Error('no tile')
  return { level, tile }
}
