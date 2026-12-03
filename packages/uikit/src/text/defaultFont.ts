// Loads the bundled default MSDF atlas (Ubuntu, the same asset NiiVue ships) into
// a UIKitFont. Browser-only (createImageBitmap); kept separate from the pure
// font.ts so unit tests and the layout math never touch assets. Both the PNG and
// the JSON are inlined. The PNG is decoded in memory, not fetched: a fetch of a
// data: URL is governed by CSP connect-src, which hosts such as OHIF restrict.

import { dataUrlBytes, parseFont, type UIKitFont } from './font'
import { UBUNTU_FONT_ATLAS, UBUNTU_FONT_METRICS } from './ubuntuFont'

let defaultFont: Promise<UIKitFont> | null = null

/**
 * Decode the bundled Ubuntu atlas and parse its metrics, once: every caller
 * (NiiVue's own text included) shares the image, so the text renderers upload
 * it once per context. Callers must not close it.
 */
export function loadDefaultFont(): Promise<UIKitFont> {
  defaultFont ??= createImageBitmap(
    new Blob([dataUrlBytes(UBUNTU_FONT_ATLAS)]),
  ).then(
    (image) => ({ metrics: parseFont(UBUNTU_FONT_METRICS), image }),
    (err) => {
      defaultFont = null
      throw err
    },
  )
  return defaultFont
}
