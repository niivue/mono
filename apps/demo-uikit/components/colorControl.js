import { UIKitControls } from '@niivue/uikit'
import { UIKitColorControlOverlay } from '@niivue/uikit/controls'

// A color control: channel sliders and named swatches set the crosshair
// color (nv.crosshairColor). No browser color picker is involved.
export function mount({ nv, font, say }) {
  const initial = nv.crosshairColor
  const colors = new UIKitColorControlOverlay(font, { cssUnits: true })
  colors.addColorControl({
    id: 'crosshair',
    label: 'Crosshair color',
    x: 16,
    y: 16,
    width: 240,
    value: initial,
    palette: [
      { name: 'Red', color: [1, 0, 0, 1] },
      { name: 'Green', color: [0, 1, 0, 1] },
      { name: 'Cyan', color: [0, 1, 1, 1] },
      { name: 'White', color: [1, 1, 1, 1] },
    ],
    onInput: (color) => {
      nv.crosshairColor = color
    },
    onChange: (color) =>
      say(`crosshair ${color.map((v) => v.toFixed(2)).join(', ')}`),
  })
  const controls = new UIKitControls().add(colors)
  const unregister = nv.registerOverlayRenderer(controls)
  const detach = controls.attach(nv)
  return () => {
    detach()
    unregister()
    controls.destroy()
    nv.crosshairColor = initial
  }
}
