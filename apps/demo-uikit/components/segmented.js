import { SLICE_TYPE } from '@niivue/niivue'
import { UIKitControls } from '@niivue/uikit'
import { UIKitSegmentedOverlay } from '@niivue/uikit/controls'

// A segmented control: one of several views (nv.sliceType).
const VIEWS = {
  axial: SLICE_TYPE.AXIAL,
  coronal: SLICE_TYPE.CORONAL,
  sagittal: SLICE_TYPE.SAGITTAL,
  mpr: SLICE_TYPE.MULTIPLANAR,
  render: SLICE_TYPE.RENDER,
}

export function mount({ nv, font, say }) {
  const initial = nv.sliceType
  const segmented = new UIKitSegmentedOverlay(font, { cssUnits: true })
  segmented.addSegmented({
    id: 'view',
    x: 16,
    y: 16,
    segments: Object.keys(VIEWS).map((value) => ({ value, label: value })),
    value: Object.keys(VIEWS).find((key) => VIEWS[key] === initial),
    onChange: (value) => {
      nv.sliceType = VIEWS[value]
      say(`${value} view`)
    },
  })
  const controls = new UIKitControls().add(segmented)
  const unregister = nv.registerOverlayRenderer(controls)
  const detach = controls.attach(nv)
  return () => {
    detach()
    unregister()
    controls.destroy()
    nv.sliceType = initial
  }
}
