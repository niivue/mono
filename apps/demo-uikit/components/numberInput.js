import { UIKitControls } from '@niivue/uikit'
import { UIKitNumberInputOverlay } from '@niivue/uikit/controls'

// A number input: sets the crosshair width (nv.crosshairWidth). Type and
// press Enter, or use the spinner, arrow keys or wheel.
export function mount({ nv, font, say }) {
  const initial = nv.crosshairWidth
  const numbers = new UIKitNumberInputOverlay(font, { cssUnits: true })
  numbers.addNumberInput({
    id: 'width',
    label: 'Crosshair width',
    x: 16,
    y: 16,
    width: 72,
    min: 0,
    max: 10,
    step: 1,
    value: initial,
    onInput: (value) => {
      nv.crosshairWidth = value
    },
    onChange: (value) => say(`crosshair width ${value}`),
  })
  const controls = new UIKitControls().add(numbers)
  const unregister = nv.registerOverlayRenderer(controls)
  const detach = controls.attach(nv)
  return () => {
    detach()
    unregister()
    controls.destroy()
    nv.crosshairWidth = initial
  }
}
