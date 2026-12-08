import { SLICE_TYPE } from '@niivue/niivue'
import { UIKitButtonOverlay } from '@niivue/uikit/controls'

// A button: each click steps NiiVue's view (nv.sliceType). Buttons route their
// own input (attach), so they need no UIKitControls layer.
const VIEWS = [
  ['Axial', SLICE_TYPE.AXIAL],
  ['Coronal', SLICE_TYPE.CORONAL],
  ['Sagittal', SLICE_TYPE.SAGITTAL],
  ['Multiplanar', SLICE_TYPE.MULTIPLANAR],
  ['Render', SLICE_TYPE.RENDER],
]

export function mount({ nv, font, say }) {
  const initialView = nv.sliceType
  let next = 0
  const buttons = new UIKitButtonOverlay(font, { cssUnits: true })
  buttons.addButton({
    id: 'view',
    label: `View: ${VIEWS[next][0]}`,
    x: 16,
    y: 16,
    width: 170,
    onClick: () => {
      const [name, sliceType] = VIEWS[next]
      nv.sliceType = sliceType
      next = (next + 1) % VIEWS.length
      buttons.updateButton('view', { label: `View: ${VIEWS[next][0]}` })
      say(`${name} view`)
    },
  })
  const unregister = nv.registerOverlayRenderer(buttons)
  const detach = buttons.attach(nv)
  return () => {
    detach()
    unregister()
    buttons.destroy()
    nv.sliceType = initialView
  }
}
