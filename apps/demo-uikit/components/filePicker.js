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
  // Every load of a picked file; the teardown restore waits for them all, or a
  // slow one would land after it.
  const loads = []
  let closed = false
  const pickers = new UIKitFilePickerOverlay(font, { cssUnits: true })
  pickers.addFilePicker({
    id: 'volume',
    label: 'Open volume...',
    x: 16,
    y: 16,
    width: 300,
    accept: acceptExtensions(['nii', 'nii.gz', 'mgz', 'nrrd', 'mha', 'mhd']),
    onPick: async ([file]) => {
      // A chooser still open at teardown must not load over the restore.
      if (closed) return
      const load = nv.loadVolumes([{ url: file, colormap: 'gray' }])
      loads.push(load)
      await load
      say(`loaded ${file.name}`)
    },
    onCancel: () => say('open cancelled'),
  })
  const controls = new UIKitControls().add(pickers)
  const unregister = nv.registerOverlayRenderer(controls)
  const detach = controls.attach(nv)
  return () => {
    closed = true
    detach()
    unregister()
    controls.destroy()
    if (loads.length)
      return Promise.allSettled(loads).then(() => nv.loadVolumes(initial))
  }
}
