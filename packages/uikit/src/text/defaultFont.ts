// Loads the bundled default MSDF atlas (Ubuntu, the same asset NiiVue ships) into
// a UIKitFont. Browser-only (createImageBitmap); kept separate from the pure
// font.ts so unit tests and the layout math never touch assets. Both the PNG and
// the JSON are inlined. The PNG is decoded in memory, not fetched: a fetch of a
// data: URL is governed by CSP connect-src, which hosts such as OHIF restrict.

import { dataUrlBytes, parseFont, type UIKitFont } from './font'
import { UBUNTU_FONT_ATLAS, UBUNTU_FONT_METRICS } from './ubuntuFont'

/** Decode the bundled Ubuntu atlas and parse its metrics: the caller owns the image. */
export async function loadDefaultFont(): Promise<UIKitFont> {
  const image = await createImageBitmap(
    new Blob([dataUrlBytes(UBUNTU_FONT_ATLAS)]),
  )
  return { metrics: parseFont(UBUNTU_FONT_METRICS), image }
}

let sharedFont: Promise<UIKitFont> | null = null

/**
 * The bundled font, decoded once and shared, NiiVue's own text included: the
 * text renderers then upload it once per context. Borrowed: do not close it.
 */
export function sharedDefaultFont(): Promise<UIKitFont> {
  sharedFont ??= loadDefaultFont().catch((err) => {
    sharedFont = null
    throw err
  })
  return sharedFont
}
