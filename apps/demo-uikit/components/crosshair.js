import { UIKitCrosshairOverlay } from '@niivue/uikit'

// A crosshair cursor drawn by UIKit: it follows the pointer over the 2D
// slices and hides when the pointer leaves them. NiiVue's own crosshair is
// untouched.
export function mount({ nv, font }) {
  const cursor = new UIKitCrosshairOverlay(font)
  const ctx = nv.createExtensionContext()
  ctx.on('slicePointerMove', ({ detail }) => {
    cursor.setCrosshair({
      at: [detail.canvasX, detail.canvasY],
      color: [0, 1, 1, 1],
      thickness: 2,
      gapPx: 6,
      armPx: 24,
    })
    nv.drawScene()
  })
  ctx.on('slicePointerLeave', () => {
    cursor.clear()
    nv.drawScene()
  })
  const unregister = nv.registerOverlayRenderer(cursor)
  return () => {
    ctx.dispose()
    unregister()
    cursor.destroy()
  }
}
