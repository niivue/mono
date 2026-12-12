// A minimal UIKit overlay that draws a fixed set of screen-space lines every
// frame, on whichever backend is live. This is the base-module proof that the
// niivue overlay lifecycle hook works end to end, and the drawing foundation the
// ruler widget builds on. Register it with `nv.registerOverlayRenderer(overlay)`.

import { UIKitInstancedOverlay } from './instancedOverlay'
import type { LineData } from './line'
import { GlLineRenderer } from './render/glInstanced'
import { WgpuLineRenderer } from './render/wgpuInstanced'

export class UIKitLineOverlay extends UIKitInstancedOverlay<LineData> {
  constructor(lines: LineData[] = []) {
    super(lines, new GlLineRenderer(), new WgpuLineRenderer())
  }

  /** Replace the lines drawn each frame. Trigger a redraw via the controller. */
  setLines(lines: LineData[]): void {
    this.records = lines
  }
}
