import { UIKitControls } from '@niivue/uikit'
import { UIKitButtonOverlay, UIKitDialogOverlay } from '@niivue/uikit/controls'

// A modal dialog: a button opens it; Reset puts the crosshair and 2D pan back
// (nv.crosshairPos, nv.pan2Dxyzmm). Escape or Cancel closes it unchanged.
export function mount({ nv, font, say }) {
  // Teardown restores both, as every component leaves the viewer as it found it.
  const crosshair = [...nv.crosshairPos]
  const pan = [...nv.pan2Dxyzmm]
  const units = { cssUnits: true }
  const buttons = new UIKitButtonOverlay(font, units)
  const dialogs = new UIKitDialogOverlay(font, units)
  dialogs.addDialog({
    id: 'reset',
    title: 'Reset view?',
    message: 'Centre the crosshair and undo any 2D pan and zoom.',
    buttons: [
      { id: 'cancel', label: 'Cancel', role: 'cancel' },
      { id: 'ok', label: 'Reset', role: 'default' },
    ],
    onClose: (result) => {
      if (result === 'ok') {
        nv.crosshairPos = [0.5, 0.5, 0.5]
        nv.pan2Dxyzmm = [0, 0, 0, 1]
      }
      say(result === 'ok' ? 'view reset' : 'reset cancelled')
    },
  })
  buttons.addButton({
    id: 'open',
    label: 'Reset view...',
    x: 16,
    y: 16,
    onClick: () => dialogs.open('reset'),
  })
  // Dialogs last: an open dialog draws on top and takes input first.
  const controls = new UIKitControls().add(buttons).add(dialogs)
  const unregister = nv.registerOverlayRenderer(controls)
  const detach = controls.attach(nv)
  return () => {
    detach()
    unregister()
    controls.destroy()
    nv.crosshairPos = crosshair
    nv.pan2Dxyzmm = pan
  }
}
