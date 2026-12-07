import { SLICE_TYPE } from '@niivue/niivue'
import { UIKitControls } from '@niivue/uikit'
import { UIKitMenuOverlay } from '@niivue/uikit/controls'

// A menu: a radio group picks the view (nv.sliceType), a check item shows the
// colorbar (nv.isColorbarVisible). Radio items in one group are exclusive.
const VIEWS = {
  axial: SLICE_TYPE.AXIAL,
  coronal: SLICE_TYPE.CORONAL,
  mpr: SLICE_TYPE.MULTIPLANAR,
}

export function mount({ nv, font, say }) {
  const initial = { sliceType: nv.sliceType, colorbar: nv.isColorbarVisible }
  const menus = new UIKitMenuOverlay(font, { cssUnits: true })
  menus.addMenu({
    id: 'view',
    label: 'View',
    x: 16,
    y: 16,
    items: [
      ...Object.keys(VIEWS).map((id) => ({
        id,
        label: id,
        kind: 'radio',
        group: 'view',
        checked: VIEWS[id] === initial.sliceType,
      })),
      { id: 'sep', kind: 'separator' },
      {
        id: 'colorbar',
        label: 'Colorbar',
        kind: 'check',
        checked: initial.colorbar,
      },
    ],
    onChange: (id, checked) => {
      if (id === 'colorbar') nv.isColorbarVisible = checked
      else if (checked) nv.sliceType = VIEWS[id]
      say(`${id}: ${checked ? 'on' : 'off'}`)
    },
  })
  const controls = new UIKitControls().add(menus)
  const unregister = nv.registerOverlayRenderer(controls)
  const detach = controls.attach(nv)
  return () => {
    detach()
    unregister()
    controls.destroy()
    nv.sliceType = initial.sliceType
    nv.isColorbarVisible = initial.colorbar
  }
}
