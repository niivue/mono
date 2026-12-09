// Extras for a core `createSlideView`: the minimap (an on-canvas UIKit
// widget), and two DOM panels, the HUD and the channel panel. The panels are
// native form controls, so Tab reaches every one, focus shows, and screen
// readers name them; canvas widgets take focus only by pointer.

import type { UIKitOverlayFrame } from '@niivue/uikit'
import {
  UIKitControls,
  type UIKitHost,
  UIKitMagnifierOverlay,
  type UIKitMagnifierOverlayOptions,
} from '@niivue/uikit'
import type {
  NVSlide,
  NVSlidePlaneIndex,
  NVSlideScreen,
  SlideView,
} from '@/index'
import {
  addChannelColormap,
  isRgbSlide,
  lookupColorMap,
  slideStatsSummary,
  toStored,
  toValue,
} from '@/index'
import { usableWindow } from '@/slide/slideChannels'
import {
  type UIKitSlideMinimapOptions,
  UIKitSlideMinimapOverlay,
} from './slideMinimapOverlay'

/**
 * A whole-slide minimap on the view's canvas, following the view's slide.
 * Presses on it never reach the view's gestures. Returns the detach function.
 */
export function attachSlideMinimap(
  view: SlideView,
  options: UIKitSlideMinimapOptions = {},
): () => void {
  const canvas = view.canvas
  let shown: NVSlide | null = null
  let minimap: UIKitSlideMinimapOverlay | null = null
  let lastFrame: UIKitOverlayFrame | null = null
  const controls = new UIKitControls()
  const sync = (): void => {
    const slide = view.slide
    if (slide === shown) return
    if (minimap) {
      controls.remove(minimap)
      minimap.destroy()
    }
    minimap = slide ? new UIKitSlideMinimapOverlay(slide, options) : null
    if (minimap) controls.add(minimap)
    // A minimap hit-tests against its last drawn layout; seed it from the last
    // frame so a press before the next draw still lands on it.
    if (minimap && lastFrame) {
      const { bounds, dpr } = lastFrame
      minimap.layoutFor(bounds.width, bounds.height, dpr)
    }
    shown = slide
  }
  // Before the control layer's listener, so a press between a slide swap and
  // the next frame reaches the new slide's minimap, not the disposed one's.
  canvas.addEventListener('pointerdown', sync, { capture: true })
  const unwire = controls.attach(slideHost(view))
  const removeOverlay = view.addOverlay({
    drawOverlay: (frame) => {
      lastFrame = frame
      sync()
      controls.drawOverlay(frame)
    },
  })
  return () => {
    removeOverlay()
    unwire()
    canvas.removeEventListener('pointerdown', sync, { capture: true })
    // Destroys its widgets, the minimap included.
    controls.destroy()
  }
}

function slideHost(view: SlideView): UIKitHost {
  const canvas = view.canvas
  return {
    canvas,
    clientToCanvas: (clientX, clientY) => {
      const r = canvas.getBoundingClientRect()
      const x = ((clientX - r.left) * canvas.width) / r.width
      const y = ((clientY - r.top) * canvas.height) / r.height
      return x >= 0 && y >= 0 && x < canvas.width && y < canvas.height
        ? [x, y]
        : null
    },
    drawScene: view.requestRender,
  }
}

/**
 * A magnifying glass on the view's canvas, drawn over the slide and any
 * overlay added before it. It enlarges the rendered frame, not a finer
 * level. Returns the detach function.
 */
export function attachSlideMagnifier(
  view: SlideView,
  options: UIKitMagnifierOverlayOptions = {},
): () => void {
  const magnifier = new UIKitMagnifierOverlay(options)
  const unwire = magnifier.attach(slideHost(view))
  const removeOverlay = view.addOverlay(magnifier)
  return () => {
    removeOverlay()
    unwire()
    magnifier.destroy()
  }
}

export type SlideHudRows = (
  slide: NVSlide,
  screen: NVSlideScreen,
) => Array<[string, string]>

/**
 * Write the slide's state into `element` (pre-formatted text, one row per
 * line) after every frame while it is not hidden. `rows` defaults to
 * `slideStatsSummary`. Returns the detach function.
 */
export function attachSlideHud(
  view: SlideView,
  element: HTMLElement,
  rows: SlideHudRows = slideStatsSummary,
): () => void {
  return view.addRenderListener((screen) => {
    const slide = view.slide
    if (element.hidden || !slide) return
    element.textContent = rows(slide, screen)
      .map(([key, text]) => `${key.padEnd(10)}${text}`)
      .join('\n')
  })
}

const FOCUS_STYLE = `.nv-slide-channels :focus-visible{outline:2px solid #74d4cf;outline-offset:1px}
.nv-slide-channels{display:grid;gap:.25rem .4rem;align-items:center;justify-content:start}
.nv-slide-channels .row{display:grid;grid-template-columns:subgrid;grid-column:1/-1;align-items:center}
.nv-slide-channels .head{font-size:.85em;opacity:.7}
.nv-slide-channels input[type=number]{width:5.5rem}`

const hexOf = (colormap: string): string => {
  const c = lookupColorMap(colormap)
  const last = (c?.R.length ?? 1) - 1
  const rgb = c ? [c.R[last], c.G[last], c.B[last]] : [255, 255, 255]
  return `#${rgb.map((v) => Number(v).toString(16).padStart(2, '0')).join('')}`
}

/**
 * Per-channel controls in `container` for the view's slide: visibility,
 * exact colour, window (in data units, through `storedToValue`), which channel
 * a windowing drag sets, and the blend. An RGB slide shows its red, green and
 * blue windows and the drag's target (all three, the default, or one). Native
 * controls: keyboard operable with visible focus. Hidden with no slide.
 * Returns the detach function.
 */
export function attachSlideChannelPanel(
  view: SlideView,
  container: HTMLElement,
): () => void {
  const style = document.createElement('style')
  style.textContent = FOCUS_STYLE
  const fieldset = document.createElement('fieldset')
  fieldset.className = 'nv-slide-channels'
  container.append(style, fieldset)
  let built: NVSlide | null | undefined
  let sync: (() => void) | null = null

  const build = (slide: NVSlide | null): void => {
    built = slide
    fieldset.replaceChildren()
    sync = null
    container.hidden = !slide
    if (!slide) return
    const rgb = isRgbSlide(slide.manifest)
    const legend = document.createElement('legend')
    legend.textContent = 'Channels'
    fieldset.append(legend)
    // Columns: name, colour (not RGB), min, max, drag target; rows share them.
    fieldset.style.gridTemplateColumns = `repeat(${rgb ? 4 : 5}, auto)`
    const group = `nv-wl-${Math.random().toString(36).slice(2)}`
    // A windowing target left from a slide with more channels.
    if (
      view.controller &&
      view.controller.windowChannel >= slide.channels.length
    )
      view.controller.windowChannel = rgb ? -1 : 0
    // -1 is all of an RGB slide's channels, else the first one.
    const targetOf = () => {
      const c = view.controller?.windowChannel ?? 0
      return c < 0 && !rgb ? 0 : c
    }
    const radio = (label: string, c: number): HTMLInputElement => {
      const target = Object.assign(document.createElement('input'), {
        type: 'radio',
        name: group,
        checked: targetOf() === c,
      })
      target.setAttribute('aria-label', `${label}: windowing drag sets`)
      target.title =
        c < 0
          ? 'A contrast (window/level) drag changes red, green and blue together'
          : `A contrast (window/level) drag changes only ${label}`
      target.addEventListener('change', () => {
        if (view.controller) view.controller.windowChannel = c
      })
      return target
    }
    // Label IDs are never windowed.
    const isLabelAt = (c: number) =>
      slide.manifest.channelInfo?.[c]?.kind === 'label'
    const span = (text: string, title = '') =>
      Object.assign(document.createElement('span'), {
        textContent: text,
        title,
      })
    if (slide.channels.some((_, c) => !isLabelAt(c))) {
      const head = document.createElement('div')
      head.className = 'row head'
      head.setAttribute('aria-hidden', 'true')
      head.append(span(''))
      if (!rgb) head.append(span(''))
      head.append(
        span('min', 'Window minimum: values at or below it show black'),
        span('max', 'Window maximum: values at or above it show full colour'),
        span('drag', 'Which channel a contrast (window/level) drag changes'),
      )
      fieldset.append(head)
    }
    if (rgb) {
      const all = document.createElement('label')
      all.className = 'row'
      const target = radio('red, green and blue', -1)
      target.style.gridColumn = '-2 / -1'
      all.append(span('all'), target)
      fieldset.append(all)
    }
    const syncs: Array<() => void> = []
    // An RGB slide windows its red, green and blue (no alpha, colour or hiding).
    const channels = rgb ? slide.channels.slice(0, 3) : slide.channels
    channels.forEach((channel, c) => {
      // Read per use: a source patches a channel's map and window in late.
      const info = () => slide.manifest.channelInfo?.[c]
      const row = document.createElement('div')
      row.className = 'row'
      row.setAttribute('role', 'group')
      row.setAttribute('aria-label', channel.name)
      const visible = Object.assign(document.createElement('input'), {
        type: 'checkbox',
        checked: channel.visible,
        title: 'Show or hide this channel',
      })
      visible.addEventListener('change', () =>
        slide.setChannel(c, { visible: visible.checked }),
      )
      const name = document.createElement('label')
      name.append(visible, ` ${channel.name}`)
      const colour = Object.assign(document.createElement('input'), {
        type: 'color',
        value: hexOf(channel.colormap),
        title: 'Channel colour',
      })
      colour.setAttribute('aria-label', `${channel.name} colour`)
      // On change, not input: each colour registers a colormap.
      colour.addEventListener('change', () => {
        const rgb = [1, 3, 5].map((i) =>
          Number.parseInt(colour.value.slice(i, i + 2), 16),
        ) as [number, number, number]
        slide.setChannel(c, { colormap: addChannelColormap(rgb) })
      })
      // Blank is the default window: an RGB bitmap's full 0..255.
      const bound = (
        label: string,
        title: string,
        rgbDefault: string,
      ): HTMLInputElement => {
        const input = Object.assign(document.createElement('input'), {
          type: 'number',
          step: 'any',
          placeholder: rgb ? rgbDefault : 'auto',
          title: `${title}. Blank: the default`,
        })
        input.setAttribute('aria-label', `${channel.name} ${label}`)
        input.addEventListener('change', () => {
          // A blank bound is the source window's, else NaN, the stored
          // range; Number('') would be 0.
          const { window, storedToValue } = info() ?? {}
          const source = usableWindow(window) ? window : undefined
          const read = (s: string, d?: number): number =>
            s.trim() ? toStored(Number(s), storedToValue) : (d ?? Number.NaN)
          const calMin = read(min.value, source?.calMin)
          const calMax = read(max.value, source?.calMax)
          if (!(calMin >= calMax)) slide.setChannel(c, { calMin, calMax })
        })
        return input
      }
      const min = bound(
        'window minimum',
        'Window minimum: values at or below it show black',
        '0',
      )
      const max = bound(
        'window maximum',
        'Window maximum: values at or above it show full colour',
        '255',
      )
      const target = radio(channel.name, c)
      const isLabel = isLabelAt(c)
      if (isLabel) row.append(name, colour)
      else if (rgb) row.append(span(channel.name), min, max, target)
      else row.append(name, colour, min, max, target)
      fieldset.append(row)
      // Values follow the slide (a drag, a source window) unless being edited.
      const set = (input: HTMLInputElement, v: string): void => {
        if (document.activeElement !== input && input.value !== v)
          input.value = v
      }
      syncs.push(() => {
        const ch = slide.channels[c]
        if (!ch) return
        visible.checked = ch.visible
        set(colour, hexOf(ch.colormap))
        const fmt = (s: number): string =>
          Number.isFinite(s)
            ? String(Number(toValue(s, info()?.storedToValue).toPrecision(6)))
            : ''
        if (isLabel) return
        set(min, fmt(ch.calMin))
        set(max, fmt(ch.calMax))
      })
    })
    if (!rgb && slide.channels.length > 1) {
      const blend = document.createElement('select')
      blend.setAttribute('aria-label', 'Channel blend')
      blend.append(new Option('max', 'max'), new Option('additive', 'additive'))
      blend.value = slide.channelBlend
      blend.title =
        'How channels combine: the brightest per pixel (max) or their sum (additive)'
      blend.addEventListener('change', () =>
        slide.setChannelBlend(blend.value as 'max' | 'additive'),
      )
      // Follows a blend set elsewhere (MCP, a script).
      syncs.push(() => {
        blend.value = slide.channelBlend
      })
      const label = document.createElement('label')
      label.style.gridColumn = '1 / -1'
      label.append('Blend ', blend)
      fieldset.append(label)
    }
    sync = () => {
      for (const s of syncs) s()
    }
    sync()
  }

  const remove = view.addRenderListener(() => {
    if (view.slide !== built) build(view.slide)
    else sync?.()
  })
  build(view.slide)
  return () => {
    remove()
    style.remove()
    fieldset.remove()
  }
}

/**
 * Focal-plane (z) and time (t) sliders in `container` for the view's slide,
 * per axis with more than one plane; hidden for a fixed source. A move calls
 * `setPlaneIndex` (async: the old plane shows until the new one is ready; a
 * superseded call changes nothing); a rejection puts the slider back and says
 * why. Native range inputs: arrow keys, visible focus. Returns the detach function.
 */
export function attachSlidePlaneControl(
  view: SlideView,
  container: HTMLElement,
): () => void {
  let builtFor: NVSlide | null = null
  let builtKey = ''
  let calls = 0
  // The plane asked for and not yet committed: requests and the sliders build
  // on it, so a t move during a pending z switch keeps the z.
  let wanted: NVSlidePlaneIndex | null = null
  const sliders: Array<{
    axis: 'z' | 't'
    input: HTMLInputElement
    text: () => void
  }> = []
  const status = document.createElement('span')
  status.setAttribute('role', 'status')
  const sync = (slide: NVSlide): void => {
    const shown = wanted ?? slide.planeIndex
    for (const { axis, input, text } of sliders) {
      input.value = String(shown[axis])
      text()
    }
  }
  const build = (): void => {
    const slide = view.slide
    const axes = slide?.planes
    const key =
      slide && axes && (axes.z > 1 || axes.t > 1) ? `${axes.z}x${axes.t}` : ''
    if (slide === builtFor && key === builtKey) {
      if (slide && key) sync(slide)
      return
    }
    builtFor = slide
    builtKey = key
    // A late answer from the slide before is not this one's.
    calls++
    wanted = null
    status.textContent = ''
    sliders.length = 0
    container.replaceChildren()
    container.hidden = !key
    if (!slide || !axes || !key) return
    for (const axis of ['z', 't'] as const) {
      const n = axes[axis]
      if (n <= 1) continue
      const input = Object.assign(document.createElement('input'), {
        type: 'range',
        min: '0',
        max: String(n - 1),
        step: '1',
        value: String(slide.planeIndex[axis]),
      })
      const out = document.createElement('output')
      const text = (): void => {
        const i = Number(input.value)
        const at = axis === 'z' ? axes.zPositionsUm?.[i] : axes.tSeconds?.[i]
        const unit = axis === 'z' ? 'µm' : 's'
        out.value = `${i + 1}/${n}${at === undefined ? '' : ` (${at} ${unit})`}`
        input.setAttribute('aria-valuetext', out.value)
      }
      input.addEventListener('input', () => {
        const id = ++calls
        status.textContent = ''
        text()
        const p = {
          ...(wanted ?? slide.planeIndex),
          [axis]: Number(input.value),
        }
        wanted = p
        Promise.resolve()
          .then(() => slide.setPlaneIndex(p))
          .then(
            () => {
              if (id !== calls) return
              wanted = null
              sync(slide)
            },
            (err: unknown) => {
              if (id !== calls) return
              wanted = null
              sync(slide)
              status.textContent = `Plane not shown: ${err instanceof Error ? err.message : String(err)}`
            },
          )
      })
      text()
      const label = document.createElement('label')
      label.append(axis === 'z' ? 'Focal plane ' : 'Time ', input, out)
      container.append(label)
      sliders.push({ axis, input, text })
    }
    container.append(status)
  }
  const remove = view.addRenderListener(build)
  build()
  return () => {
    remove()
    container.replaceChildren()
  }
}
