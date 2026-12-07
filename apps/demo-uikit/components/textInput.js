import { UIKitControls } from '@niivue/uikit'
import { UIKitTextInputOverlay } from '@niivue/uikit/controls'

// A text input: type a colormap name (hot, winter, viridis...) and press
// Enter to apply it to the volume. Escape reverts the text.
export function mount({ nv, font, say }) {
  const initial = nv.volumes[0]?.colormap ?? 'gray'
  const texts = new UIKitTextInputOverlay(font, { cssUnits: true })
  texts.addTextInput({
    id: 'colormap',
    label: 'Colormap',
    x: 16,
    y: 16,
    width: 200,
    value: initial,
    maxLength: 40,
    onSubmit: (text) => {
      const name = nv.colormaps.find(
        (c) => c.toLowerCase() === text.trim().toLowerCase(),
      )
      if (name) nv.setVolume(0, { colormap: name })
      say(
        name
          ? `colormap: ${name}`
          : `no colormap named ${JSON.stringify(text)}`,
      )
    },
  })
  const controls = new UIKitControls().add(texts)
  const unregister = nv.registerOverlayRenderer(controls)
  const detach = controls.attach(nv)
  return () => {
    detach()
    unregister()
    controls.destroy()
    nv.setVolume(0, { colormap: initial })
  }
}
