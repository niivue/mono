import { UIKitControls } from '@niivue/uikit'
import { UIKitTextLabelOverlay } from '@niivue/uikit/controls'

// A text label: a draggable note that shows NiiVue's location readout
// (the locationChange event). Drag it anywhere; onMove reports where.
export function mount({ nv, font, say }) {
  const labels = new UIKitTextLabelOverlay(font, { cssUnits: true })
  const label = { id: 'where', x: 16, y: 32 }
  labels.addLabel({
    ...label,
    text: 'Click a slice',
    onMove: (_id, x, y) => {
      Object.assign(label, { x, y })
      labels.updateLabel('where', { x, y })
      say(`label at ${Math.round(x)}, ${Math.round(y)}`)
    },
  })
  const showLocation = (e) => {
    labels.updateLabel('where', { text: e.detail.string })
    nv.drawScene()
  }
  nv.addEventListener('locationChange', showLocation)
  const controls = new UIKitControls().add(labels)
  const unregister = nv.registerOverlayRenderer(controls)
  const detach = controls.attach(nv)
  return () => {
    nv.removeEventListener('locationChange', showLocation)
    detach()
    unregister()
    controls.destroy()
  }
}
