/**
 * Pen stroke frame timing, which makes drawing responsiveness visible on a
 * large volume.
 */

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = sorted.length >> 1
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

/**
 * Report the frame intervals of each pen stroke (a left-button drag on
 * `target` while `isDrawing()`): the drawing is refreshed once per frame, so a
 * slow refresh shows up as long frames.
 */
export function reportStrokeFrames(
  target: HTMLElement,
  isDrawing: () => boolean,
  report: (text: string) => void,
): void {
  let intervals: number[] | null = null
  let last = -1
  let frame = 0
  const tick = (now: number) => {
    if (!intervals) return
    // The first frame may have begun before the stroke did.
    if (last >= 0) intervals.push(now - last)
    last = now
    frame = requestAnimationFrame(tick)
  }
  target.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !isDrawing()) return
    intervals = []
    last = -1
    frame = requestAnimationFrame(tick)
  })
  const end = () => {
    const done = intervals
    intervals = null
    // A stroke starting before this callback ran would inherit its chain.
    cancelAnimationFrame(frame)
    if (!done?.length) return
    report(
      `Stroke: ${done.length} frames, median ${median(done).toFixed(0)} ms, ` +
        `worst ${Math.max(...done).toFixed(0)} ms`,
    )
  }
  // On window: the pointer may be released outside the canvas.
  window.addEventListener('pointerup', end)
  window.addEventListener('pointercancel', end)
}
