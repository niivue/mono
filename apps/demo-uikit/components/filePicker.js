import { UIKitControls } from '@niivue/uikit'
import {
  acceptExtensions,
  UIKitFilePickerOverlay,
} from '@niivue/uikit/controls'

// A file picker: the button and readout draw on the canvas, the chooser is
// the browser's. The picked file replaces the volume (nv.loadVolumes).
// Teardown returns the reload so the next component sees the original volume.
export function mount({ nv, font, say }) {
  const initial = nv.volumes.map(({ url, colormap }) => ({ url, colormap }))
  let replaced = false
  const pickers = new UIKitFilePickerOverlay(font, { cssUnits: true })
  pickers.addFilePicker({
    id: 'volume',
    label: 'Open volume...',
    x: 16,
    y: 16,
    width: 300,
    accept: acceptExtensions(['nii', 'nii.gz', 'mgz', 'nrrd', 'mha', 'mhd']),
    onPick: async ([file]) => {
      replaced = true
      await nv.loadVolumes([{ url: file, colormap: 'gray' }])
      say(`loaded ${file.name}`)
    },
    onCancel: () => say('open cancelled'),
  })
  const controls = new UIKitControls().add(pickers)
  const unregister = nv.registerOverlayRenderer(controls)
  const detach = controls.attach(nv)
  return () => {
    detach()
    unregister()
    controls.destroy()
    if (replaced) return nv.loadVolumes(initial)
  }
}
