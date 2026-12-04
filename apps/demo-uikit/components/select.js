import { UIKitControls } from '@niivue/uikit'
import { UIKitSelectOverlay } from '@niivue/uikit/controls'

// A select: picks the volume's colormap from every one NiiVue has. The list
// is taller than the canvas, so the popup scrolls.
export function mount({ nv, font, say }) {
  const initial = nv.volumes[0]?.colormap ?? 'gray'
  const selects = new UIKitSelectOverlay(font, { cssUnits: true })
  selects.addSelect({
    id: 'colormap',
    x: 16,
    y: 16,
    width: 180,
    options: nv.colormaps.map((name) => ({ value: name, label: name })),
    value: nv.colormaps.find((c) => c.toLowerCase() === initial.toLowerCase()),
    onChange: (value) => {
      nv.setVolume(0, { colormap: value })
      say(`colormap: ${value}`)
    },
  })
  const controls = new UIKitControls().add(selects)
  const unregister = nv.registerOverlayRenderer(controls)
  const detach = controls.attach(nv)
  return () => {
    detach()
    unregister()
    controls.destroy()
    nv.setVolume(0, { colormap: initial })
  }
}
