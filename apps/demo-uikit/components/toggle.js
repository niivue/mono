import { UIKitControls } from '@niivue/uikit'
import { UIKitToggleOverlay } from '@niivue/uikit/controls'

// A toggle: shows or hides NiiVue's colorbar (nv.isColorbarVisible).
export function mount({ nv, font, say }) {
  const initial = nv.isColorbarVisible
  const toggles = new UIKitToggleOverlay(font, { cssUnits: true })
  toggles.addToggle({
    id: 'colorbar',
    label: 'Colorbar',
    x: 16,
    y: 16,
    checked: initial,
    onChange: (checked) => {
      nv.isColorbarVisible = checked
      say(`colorbar: ${checked ? 'on' : 'off'}`)
    },
  })
  const controls = new UIKitControls().add(toggles)
  const unregister = nv.registerOverlayRenderer(controls)
  const detach = controls.attach(nv)
  return () => {
    detach()
    unregister()
    controls.destroy()
    nv.isColorbarVisible = initial
  }
}
