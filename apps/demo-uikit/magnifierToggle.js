import { UIKitMagnifierOverlay } from '@niivue/uikit'

// A checkbox that shows a lens following the pointer. Bound after the page's
// other overlays are registered, so the lens magnifies them too.
export function bindMagnifierToggle(nv, checkbox) {
  let unmagnify = null
  checkbox.addEventListener('change', () => {
    if (checkbox.checked) {
      // A press exits the lens: untick the toggle, which tears it down.
      const lens = new UIKitMagnifierOverlay({
        zoom: 3,
        onExit: () => checkbox.click(),
      })
      const unregister = nv.registerOverlayRenderer(lens)
      const detach = lens.attach(nv)
      unmagnify = () => {
        detach()
        unregister()
        lens.destroy()
      }
    } else {
      unmagnify?.()
      unmagnify = null
    }
    nv.drawScene()
  })
}
