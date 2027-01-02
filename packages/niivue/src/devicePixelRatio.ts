/**
 * The device pixel ratio a canvas renders at: `forced` when it is above 0
 * (the `devicePixelRatio` option; -1 means auto), else the window's ratio, else
 * 1 outside a window.
 */
export function effectiveDevicePixelRatio(forced = -1): number {
  if (forced > 0) return forced
  return typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1
}

/**
 * Set a canvas's pixel size. One with no CSS size is laid out at its pixel
 * size, so on a high-DPI screen each resize would enlarge it and trigger the
 * next: pin it to the size it had.
 */
export function setCanvasPixels(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
): void {
  if (canvas.width === width && canvas.height === height) return
  const css = globalThis.getComputedStyle?.(canvas) // live; none in a worker
  // Hidden or detached with an auto side: nothing to measure until it is shown.
  if (css && Number.isNaN(parseFloat(css.width) + parseFloat(css.height)))
    return
  const before = { width: css?.width, height: css?.height }
  canvas.width = width
  canvas.height = height
  if (!css) return
  // Under a pixel is rounding: an aspect-ratio height follows whole pixels.
  for (const side of ['width', 'height'] as const)
    if (Math.abs(parseFloat(css[side]) - parseFloat(before[side])) >= 1)
      canvas.style[side] = before[side]
}
