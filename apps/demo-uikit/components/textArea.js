import { UIKitControls } from '@niivue/uikit'
import { UIKitTextAreaOverlay } from '@niivue/uikit/controls'

// A text area: one "key: value" per line, Cmd/Ctrl+Enter applies them to the
// volume (nv.setVolume). Keys are colormap and opacity.
export function mount({ nv, font, say }) {
  const { colormap, opacity } = nv.volumes[0] ?? {
    colormap: 'gray',
    opacity: 1,
  }
  const areas = new UIKitTextAreaOverlay(font, { cssUnits: true })
  areas.addTextArea({
    id: 'settings',
    label: 'Volume settings',
    x: 16,
    y: 16,
    width: 260,
    rows: 3,
    value: 'colormap: hot\nopacity: 0.6',
    maxLength: 400,
    onSubmit: (text) => {
      const update = {}
      for (const [, key, value] of text.matchAll(
        /^\s*(colormap|opacity)\s*:\s*(\S+)/gm,
      ))
        update[key] = key === 'opacity' ? Number(value) : value
      if (
        'opacity' in update &&
        !(update.opacity >= 0 && update.opacity <= 1)
      ) {
        say('opacity must be a number from 0 to 1')
        return
      }
      nv.setVolume(0, update)
      say(`applied ${JSON.stringify(update)}`)
    },
  })
  const controls = new UIKitControls().add(areas)
  const unregister = nv.registerOverlayRenderer(controls)
  const detach = controls.attach(nv)
  return () => {
    detach()
    unregister()
    controls.destroy()
    nv.setVolume(0, { colormap, opacity })
  }
}
