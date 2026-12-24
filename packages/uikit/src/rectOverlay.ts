// A UIKit overlay that draws a set of filled rounded rectangles every frame, on
// whichever backend is live: the filled-shape counterpart of UIKitLineOverlay,
// and the surface the button widget (and later panels) build on.

import { UIKitInstancedOverlay } from './instancedOverlay'
import type { RectData } from './rect'
import { GlRectRenderer } from './render/glInstanced'
import { WgpuRectRenderer } from './render/wgpuInstanced'

export class UIKitRectOverlay extends UIKitInstancedOverlay<RectData> {
  constructor(rects: RectData[] = []) {
    super(rects, new GlRectRenderer(), new WgpuRectRenderer())
  }

  /** Replace the rects drawn each frame. Trigger a redraw via the host. */
  setRects(rects: RectData[]): void {
    this.records = rects
  }
}
