import { UIKitRulerOverlay } from '@niivue/uikit'

// A ruler: click a slice to anchor it, move to stretch it, click again to fix
// it. Slice pointer events give device pixels for the drawing and world mm
// for the length. The ruler only draws: it never stops NiiVue's own clicks.
const COLOR = [1, 0.85, 0, 1]

export function mount({ nv, font, say }) {
  const ruler = new UIKitRulerOverlay(font)
  const ctx = nv.createExtensionContext()
  let anchor = null
  const drawTo = ({ canvasX, canvasY, mm }) => {
    const length = Math.hypot(
      mm[0] - anchor.mm[0],
      mm[1] - anchor.mm[1],
      mm[2] - anchor.mm[2],
    )
    ruler.setRuler({
      a: anchor.screen,
      b: [canvasX, canvasY],
      length,
      units: 'mm',
      sizePx: 22,
      showTickNumbers: true,
      lineColor: COLOR,
      textColor: COLOR,
    })
    nv.drawScene()
    return length
  }
  ctx.on('slicePointerMove', ({ detail }) => {
    if (anchor && detail.mm)
      say(`${drawTo(detail).toFixed(1)} mm (click to fix)`)
  })
  ctx.on('slicePointerUp', ({ detail }) => {
    if (!detail.mm) return
    if (anchor) {
      say(`${drawTo(detail).toFixed(1)} mm`)
      anchor = null
      return
    }
    anchor = { screen: [detail.canvasX, detail.canvasY], mm: detail.mm }
    ruler.clear()
    nv.drawScene()
    say('move, then click to fix')
  })
  const unregister = nv.registerOverlayRenderer(ruler)
  say('click a slice to start a ruler')
  return () => {
    ctx.dispose()
    unregister()
    ruler.destroy()
  }
}
