// Stretch: draws a one-channel slide through an asinh or log curve, since
// astronomy images hold faint and very bright detail together. The curve is a
// colormap; NiiVue's own window stays linear.
import type { NVChannel, NVSlide, SlideView } from '@niivue/niivue'
import { addColormap, isRgbSlide, lookupColorMap } from '@niivue/niivue'

// Steeper curves band: the colormap has 256 steps.
const CURVES: Record<string, (t: number) => number> = {
  asinh: (t) => Math.asinh(10 * t) / Math.asinh(10),
  log: (t) => Math.log1p(30 * t) / Math.log1p(30),
}
const RAMP = Array.from({ length: 256 }, (_, i) => i)
// Linear windows end at 98%, where a galaxy's core is already white.
const HIGH = 0.998
const GRID = 128

/** The bright end of the shown plane in stored values, from the tiles loaded so far. */
function brightEnd(slide: NVSlide): number | undefined {
  const { width, height } = slide.manifest
  const values: number[] = []
  for (let i = 0; i < GRID * GRID; i++) {
    const x = (((i % GRID) + 0.5) * width) / GRID
    const y = ((Math.floor(i / GRID) + 0.5) * height) / GRID
    const value = slide.sampleAt(x, y)[0]?.stored
    if (typeof value === 'number' && Number.isFinite(value)) values.push(value)
  }
  values.sort((a, b) => a - b)
  return values[Math.floor((values.length - 1) * HIGH)]
}

/** Wires the Stretch menu to `view`; call `sync` after each frame. */
export function attachStretch(view: SlideView, menu: HTMLSelectElement) {
  // What Linear restores, while a curve is on.
  let on: {
    slide: NVSlide
    z: number
    t: number
    before: NVChannel
    colormap: string
  } | null = null

  const restore = (): void => {
    if (on && on.slide === view.slide) {
      const { colormap, calMin, calMax } = on.before
      on.slide.setChannel(0, { colormap, calMin, calMax })
    }
    on = null
  }
  menu.addEventListener('change', () => {
    const { slide } = view
    const curve = CURVES[menu.value]
    if (!slide || !curve) return restore()
    const now = slide.channels[0] as NVChannel
    const before = on?.before ?? now
    const base = lookupColorMap(before.colormap)
    const ramp = (stops: number[] = [255]) =>
      RAMP.map((i) => Math.round(Number(stops.at(-1)) * curve(i / 255)))
    const colormap = addColormap(`Stretch ${menu.value}`, {
      R: ramp(base?.R),
      G: ramp(base?.G),
      B: ramp(base?.B),
    })
    const high = brightEnd(slide)
    const calMax = high !== undefined && high > now.calMin ? high : now.calMax
    on = { slide, ...slide.planeIndex, before, colormap }
    slide.setChannel(0, { colormap, calMax })
  })
  return {
    sync(): void {
      const { slide } = view
      const info = slide?.manifest.channelInfo
      menu.disabled =
        !slide ||
        isRgbSlide(slide.manifest) ||
        info?.length !== 1 ||
        info[0]?.kind === 'label'
      // The window belongs to the plane it was measured on.
      const plane = slide?.planeIndex
      const isSamePlane =
        on?.slide === slide && on?.z === plane?.z && on?.t === plane?.t
      if (on && isSamePlane && slide?.channels[0]?.colormap === on.colormap)
        return
      // A colour picked in the channel panel replaces the curve, and stays.
      if (!isSamePlane) restore()
      on = null
      menu.value = 'linear'
    },
  }
}
