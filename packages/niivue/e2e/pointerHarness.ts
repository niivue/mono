/**
 * Browser-side pointer harness merged onto `window.__e2eHelpers` in `sharedPage.ts`.
 */
export const POINTER_HARNESS_INSTALL = `
  Object.assign(window.__e2eHelpers, {
    pointerRig(w = 400, h = w, onRelease) {
      const c = window.__e2eHelpers.makeCanvas(
        w,
        h,
        'position:fixed;left:0;top:0;width:' + w + 'px;height:' + h + 'px',
      )
      c.width = w
      c.height = h
      c.setPointerCapture = () => {}
      c.releasePointerCapture = () => {
        onRelease?.()
      }
      const r = c.getBoundingClientRect()
      const ev = (type, x = 0, y = 0, opts = {}) =>
        c.dispatchEvent(
          new (opts.Ctor ?? PointerEvent)(type, {
            pointerId: 1,
            bubbles: true,
            cancelable: true,
            clientX: r.left + x,
            clientY: r.top + y,
            button: opts.button ?? (type === 'pointermove' ? -1 : 0),
            buttons: opts.buttons ?? 1,
            pointerType: 'mouse',
            shiftKey: opts.shiftKey ?? false,
          }),
        )
      const drag = (pts, shiftKey = false) => {
        ev('pointerdown', pts[0][0], pts[0][1], { button: 0, shiftKey })
        for (const p of pts.slice(1))
          ev('pointermove', p[0], p[1], { button: -1, shiftKey })
        const last = pts[pts.length - 1]
        ev('pointerup', last[0], last[1], { button: 0, shiftKey })
      }
      return { c, r, ev, drag }
    },
  })
`
