import { UIKitImageOverlay } from '@niivue/uikit'

// An image: any canvas or bitmap drawn over a box. Here a histogram of the
// volume's voxels, drawn once to a 2D canvas and shown in the bottom left.
export function mount({ nv }) {
  // img holds the raw stored values; zeros (background) are left out.
  const { img } = nv.volumes[0]
  let max = 0
  for (const v of img) if (v > max) max = v
  const bins = new Uint32Array(128)
  for (const v of img)
    if (v > 0) bins[Math.min(127, Math.floor((v / max) * 128))]++
  const canvas = Object.assign(document.createElement('canvas'), {
    width: 256,
    height: 96,
  })
  const g = canvas.getContext('2d')
  g.fillStyle = 'rgba(0, 0, 0, 0.6)'
  g.fillRect(0, 0, 256, 96)
  g.fillStyle = '#4cf'
  const peak = Math.max(...bins)
  for (const [i, n] of bins.entries()) {
    const h = (n / peak) * 92
    g.fillRect(i * 2, 96 - h, 2, h)
  }
  const image = new UIKitImageOverlay()
  // Placed each frame from its bounds and dpr, so it stays in the corner on resize.
  const unregister = nv.registerOverlayRenderer({
    drawOverlay(frame) {
      const { x, y, height } = frame.bounds
      const k = frame.dpr
      image.setImage(canvas, 1, {
        x: x + 16 * k,
        y: y + height - 112 * k,
        width: 256 * k,
        height: 96 * k,
      })
      image.drawOverlay(frame)
    },
  })
  return () => {
    unregister()
    image.destroy()
  }
}
