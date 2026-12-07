import { UIKitControls } from '@niivue/uikit'
import {
  acceptExtensions,
  UIKitFilePickerOverlay,
} from '@niivue/uikit/controls'

// A file picker: the button and readout draw on the canvas, the chooser is
// the browser's. The picked file replaces the volume (nv.loadVolumes).
// Teardown returns the reload so the next component sees the original volume.
export function mount({ nv, font, say }) {
  // The volumes a pick displaces, taken just before it (a document dropped
  // since mount or since the last pick is the scene to return to, with its
  // annotations). The volumes themselves, not their urls: a dropped file's url
  // is only its name. loadVolumes keeps a copy's img (it nulls the replaced
  // object's) but frees its GPU textures, so the copies leave `gpu` behind.
  let displaced = null
  // The picked volume shown now; restored over only while it is still shown, so
  // a later document or volume load wins.
  let picked = null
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
      if (!picked || nv.volumes[0] !== picked)
        displaced = nv.volumes.map(({ gpu: _gpu, ...volume }) => volume)
      const load = nv.loadVolumes([{ url: file, colormap: 'gray' }])
      loads.push(load)
      try {
        await load
        picked = nv.volumes[0]
        say(`loaded ${file.name}`)
      } catch (e) {
        say(`could not load ${file.name}: ${e.message}`)
      }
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
    // A failed pick left the original volume in place.
    if (loads.length)
      return Promise.allSettled(loads).then(
        () => picked && nv.volumes[0] === picked && nv.loadVolumes(displaced),
      )
  }
}
