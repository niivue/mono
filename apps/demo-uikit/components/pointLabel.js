import { SLICE_TYPE } from '@niivue/niivue'
import { UIKitPointLabelOverlay } from '@niivue/uikit'

// Point labels: callouts pinned to world-mm points of the 3D render. The
// projector (nv.mmToRenderCanvas) runs every frame, so the labels follow the
// rotation. It projects onto the render tile only, hence the RENDER view.
const LABELS = [
  { mm: [0, 0, 0], text: 'Origin' },
  { mm: [-38, -22, 56], text: 'Left motor' },
  { mm: [0, -80, 10], text: 'Visual' },
]

export function mount({ nv, font, say }) {
  const initialView = nv.sliceType
  nv.sliceType = SLICE_TYPE.RENDER
  const pins = new UIKitPointLabelOverlay(
    font,
    (mm) => nv.mmToRenderCanvas([mm[0], mm[1], mm[2]]),
    LABELS,
  )
  const unregister = nv.registerOverlayRenderer(pins)
  say('drag to rotate; the labels follow')
  return () => {
    unregister()
    pins.destroy()
    nv.sliceType = initialView
  }
}
