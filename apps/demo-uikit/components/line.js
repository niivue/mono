import { buildLine, UIKitLineOverlay } from '@niivue/uikit'

// Lines: each click on a slice adds a vertex to a polyline. Points are device
// pixels, so the line stays put on screen while the slices change under it.
export function mount({ nv, say }) {
  const lines = new UIKitLineOverlay()
  const ctx = nv.createExtensionContext()
  const points = []
  ctx.on('slicePointerUp', ({ detail: { canvasX, canvasY } }) => {
    points.push([canvasX, canvasY])
    lines.setLines(
      points
        .slice(1)
        .map(([x, y], i) =>
          buildLine(points[i][0], points[i][1], x, y, 3, [1, 0.3, 0.8, 1]),
        ),
    )
    nv.drawScene()
    say(`${points.length} points`)
  })
  const unregister = nv.registerOverlayRenderer(lines)
  say('click slices to draw a polyline')
  return () => {
    ctx.dispose()
    unregister()
    lines.destroy()
  }
}
