import { afterEach, expect, test } from 'bun:test'
import type { SlideView } from '@/index'
import { attachSlideChannelPanel } from './slideView'

// No DOM under bun: just enough element surface for the channel panel.
type El = {
  tag: string
  value: string
  children: El[]
  [k: string]: unknown
}
function el(tag: string): El {
  const e: El = {
    tag,
    value: '',
    children: [],
    hidden: false,
    style: {},
    append: (...c: unknown[]) => {
      for (const x of c) if (typeof x === 'object') e.children.push(x as El)
    },
    replaceChildren: () => {
      e.children.length = 0
    },
    remove: () => {},
    setAttribute: () => {},
    addEventListener: (_: string, f: () => void) => {
      e.onchange = f
    },
  }
  return e
}
const saved = { document: globalThis.document, Option: globalThis.Option }
afterEach(() => Object.assign(globalThis, saved))

const find = (e: El, tag: string): El | undefined =>
  e.tag === tag ? e : e.children.map((c) => find(c, tag)).find(Boolean)

test('the blend select follows a blend set elsewhere', () => {
  Object.assign(globalThis, {
    document: { createElement: el, activeElement: null },
    Option: class {
      constructor(
        public text: string,
        public value: string,
      ) {}
    },
  })
  const channel = {
    name: 'c',
    visible: true,
    colormap: 'gray',
    calMin: 0,
    calMax: 1,
  }
  const slide = {
    manifest: { levels: [], channelInfo: [{}, {}] },
    channels: [channel, { ...channel }],
    channelBlend: 'max',
  }
  let onRender = (): void => {}
  const view = {
    slide,
    controller: null,
    addRenderListener: (fn: () => void) => {
      onRender = fn
      return () => {}
    },
  }
  const container = el('div')
  attachSlideChannelPanel(
    view as unknown as SlideView,
    container as unknown as HTMLElement,
  )
  const blend = find(container, 'select')
  expect(blend?.value).toBe('max')
  slide.channelBlend = 'additive'
  onRender()
  expect(blend?.value).toBe('additive')
})

// An RGB slide's windows are drawn now (NVSlide.rgbWindow), so the panel
// lists red, green and blue, and the drag's default target is all three.
test('an RGB slide shows its three windows and an "all" target', () => {
  Object.assign(globalThis, {
    document: { createElement: el, activeElement: null },
    Option: class {},
  })
  const channel = (name: string) => ({
    name,
    visible: true,
    colormap: 'gray',
    calMin: 0,
    calMax: 255,
  })
  const set: Array<[number, object]> = []
  const view = {
    slide: {
      manifest: { levels: [{ codec: 'raw-rgba' }] },
      channels: ['red', 'green', 'blue', 'alpha'].map(channel),
      channelBlend: 'additive',
      setChannel: (c: number, u: object) => set.push([c, u]),
    },
    controller: { windowChannel: -1 },
    addRenderListener: () => () => {},
  }
  const container = el('div')
  attachSlideChannelPanel(
    view as unknown as SlideView,
    container as unknown as HTMLElement,
  )
  const all = (e: El): El[] => [e, ...e.children.flatMap(all)]
  const radios = all(container).filter((e) => e.type === 'radio')
  expect(container.hidden).toBe(false)
  expect(radios).toHaveLength(4) // all, red, green, blue
  expect(radios.map((r) => r.checked)).toEqual([true, false, false, false])
  expect(find(container, 'select')).toBeUndefined()
  // A blank bound is the default (NaN), not 0: a red minimum alone applies.
  const [redMin, redMax] = all(container).filter((e) => e.type === 'number')
  redMin.value = '30'
  redMax.value = ''
  ;(redMin.onchange as () => void)()
  expect(set).toEqual([[0, { calMin: 30, calMax: Number.NaN }]])
})

// A cleared box restores the source (OMERO) window, not the stored range.
test('a blank bound on a channel with a source window restores it', () => {
  Object.assign(globalThis, {
    document: { createElement: el, activeElement: null },
    Option: class {},
  })
  const set: Array<[number, object]> = []
  const view = {
    slide: {
      manifest: {
        levels: [],
        channelInfo: [{ window: { calMin: 1000, calMax: 2000 } }],
      },
      channels: [
        {
          name: 'c',
          visible: true,
          colormap: 'gray',
          calMin: 1200,
          calMax: 1500,
        },
      ],
      channelBlend: 'max',
      setChannel: (c: number, u: object) => set.push([c, u]),
    },
    controller: null,
    addRenderListener: () => () => {},
  }
  const container = el('div')
  attachSlideChannelPanel(
    view as unknown as SlideView,
    container as unknown as HTMLElement,
  )
  const all = (e: El): El[] => [e, ...e.children.flatMap(all)]
  const [lo, hi] = all(container).filter((e) => e.type === 'number')
  lo.value = ''
  hi.value = '1800'
  ;(lo.onchange as () => void)()
  expect(set).toEqual([[0, { calMin: 1000, calMax: 1800 }]])
  // A map patched in after the panel opened (zarrSlideSource) is used.
  view.slide.manifest.channelInfo[0] = {
    window: { calMin: 1000, calMax: 2000 },
    storedToValue: { scale: 2, offset: 0 },
  } as never
  lo.value = '30'
  ;(lo.onchange as () => void)()
  expect(set[1]).toEqual([0, { calMin: 15, calMax: 900 }])
  // An unusable source window is no default: the stored range (NaN) is.
  view.slide.manifest.channelInfo[0] = {
    window: { calMin: 2000, calMax: 1000 },
  } as never
  lo.value = ''
  ;(lo.onchange as () => void)()
  expect(set[2]).toEqual([0, { calMin: Number.NaN, calMax: 1800 }])
})
