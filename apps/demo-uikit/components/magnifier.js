import { UIKitMagnifierOverlay } from '@niivue/uikit'

// A magnifier: a lens over the pointer that zooms whatever is drawn under it,
// overlays included. A press exits the lens; this demo just shows it again.
export function mount({ nv, say }) {
  const lens = new UIKitMagnifierOverlay({
    zoom: 3,
    radiusCss: 90,
    onExit: () => say('lens exited; pick it again to re-enter'),
  })
  const unregister = nv.registerOverlayRenderer(lens)
  const detach = lens.attach(nv)
  say('move over the canvas; press to exit the lens')
  return () => {
    detach()
    unregister()
    lens.destroy()
  }
}
