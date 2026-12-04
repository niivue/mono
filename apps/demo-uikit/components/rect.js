import { buildRect, UIKitRectOverlay } from '@niivue/uikit'

// Rectangles: outline the tile under the pointer. nv.getScreenTiles() gives
// each tile's [left, top, width, height] in device pixels, as the slice
// pointer events do.
export function mount({ nv }) {
  const frame = new UIKitRectOverlay()
  const ctx = nv.createExtensionContext()
  let hovered = null
  const outline = (tile) => {
    // getScreenTiles() returns fresh objects, so compare by position.
    const key = tile?.leftTopWidthHeight?.join() ?? null
    if (key === hovered) return
    hovered = key
    const [x, y, width, height] = tile?.leftTopWidthHeight ?? [0, 0, 0, 0]
    frame.setRects(
      tile
        ? [
            buildRect({
              x,
              y,
              width,
              height,
              radius: 8,
              borderWidth: 3,
              fill: [0, 0, 0, 0],
              border: [1, 0.6, 0, 1],
            }),
          ]
        : [],
    )
    nv.drawScene()
  }
  ctx.on('slicePointerMove', ({ detail: { canvasX, canvasY } }) =>
    outline(
      nv
        .getScreenTiles()
        .find(
          ({ leftTopWidthHeight: [l, t, w, h] = [] }) =>
            canvasX >= l && canvasX < l + w && canvasY >= t && canvasY < t + h,
        ) ?? null,
    ),
  )
  ctx.on('slicePointerLeave', () => outline(null))
  const unregister = nv.registerOverlayRenderer(frame)
  return () => {
    ctx.dispose()
    unregister()
    frame.destroy()
  }
}
