import { UIKitControls } from '@niivue/uikit'
import { UIKitSliderOverlay } from '@niivue/uikit/controls'

// A slider: sets the display gamma (nv.gamma). onInput fires during a drag,
// onChange once when it ends.
export function mount({ nv, font, say }) {
  const initial = nv.gamma
  const sliders = new UIKitSliderOverlay(font, { cssUnits: true })
  sliders.addSlider({
    id: 'gamma',
    label: 'Gamma',
    x: 16,
    y: 16,
    width: 240,
    min: 0.1,
    max: 3,
    step: 0.05,
    value: initial,
    showValue: true,
    onInput: (value) => {
      nv.gamma = value
    },
    onChange: (value) => say(`gamma ${value}`),
  })
  const controls = new UIKitControls().add(sliders)
  const unregister = nv.registerOverlayRenderer(controls)
  const detach = controls.attach(nv)
  return () => {
    detach()
    unregister()
    controls.destroy()
    nv.gamma = initial
  }
}
