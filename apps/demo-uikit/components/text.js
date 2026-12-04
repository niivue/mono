import { UIKitTextOverlay } from '@niivue/uikit'

// Text: a readout of the voxel under the pointer, in device pixels with an
// outline so it reads over any slice.
export function mount({ nv, font }) {
  const text = new UIKitTextOverlay(font)
  const ctx = nv.createExtensionContext()
  ctx.on('slicePointerMove', ({ detail: { canvasX, canvasY, voxel, mm } }) => {
    // Device pixels per CSS pixel, so the text keeps its CSS size.
    const dpr = nv.canvas.width / nv.canvas.clientWidth
    text.setItems([
      {
        str: `voxel ${voxel.join(', ')}  mm ${mm.map((v) => v.toFixed(1)).join(', ')}`,
        x: canvasX + 12 * dpr,
        y: canvasY - 12 * dpr,
        sizePx: 16 * dpr,
        color: [1, 1, 1, 1],
        outlineWidthPx: 2 * dpr,
      },
    ])
    nv.drawScene()
  })
  ctx.on('slicePointerLeave', () => {
    text.setItems([])
    nv.drawScene()
  })
  const unregister = nv.registerOverlayRenderer(text)
  return () => {
    ctx.dispose()
    unregister()
    text.destroy()
  }
}
