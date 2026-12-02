import { describe, expect, test } from 'bun:test'
import type { NVSlide } from './NVSlide'
import { NVSlideAnnotations } from './slideAnnotations'
import {
  slideAnnotationText,
  slideOverlayContent,
  slideScaleBar,
} from './slideOverlay'

const slide = (pixelSpacingMM?: [number, number]) =>
  ({
    manifest: { pixelSpacingMM },
    slideToScreen: (x: number, y: number) => ({ xCss: x, yCss: y }),
    viewport: { scale: 1 },
  }) as unknown as NVSlide

const source = {
  measurements: [{ start: { x: 0, y: 0 }, end: { x: 30, y: 40 } }],
  activeMeasurement: null,
  selection: null,
}
const screen = { widthCss: 100, heightCss: 100, devicePixelRatio: 2 }

describe('slideOverlayContent', () => {
  test('a ruler measures in mm and sits in device pixels', () => {
    const [r] = slideOverlayContent(slide([0.1, 0.1]), screen, source).rulers
    expect(r).toMatchObject({ sx: 0, sy: 0, ex: 60, ey: 80 })
    expect(r.distance).toBeCloseTo(5)
    expect(r.label).toBeUndefined()
  })

  test('a sub-millimetre ruler reads in micrometres', () => {
    const [r] = slideOverlayContent(
      slide([0.0036, 0.0036]),
      screen,
      source,
    ).rulers
    expect(r.label).toBe('180.0 µm')
  })

  test('without spacing a ruler reads in px and has no ticks', () => {
    const [r] = slideOverlayContent(slide(), screen, source).rulers
    expect(r.distance).toBe(0)
    expect(r.label).toBe('50 px')
  })
})

test('annotations draw as culled device-pixel segments with a label', () => {
  const annotations = new NVSlideAnnotations(() => [0.001, 0.001])
  annotations.add(
    'rectangle',
    [
      { x: 10, y: 10 },
      { x: 20, y: 30 },
    ],
    'tumour',
  )
  // Off-screen (the screen is 100 css px): culled.
  annotations.add('freehandLine', [
    { x: 200, y: 0 },
    { x: 300, y: 0 },
  ])
  const p = { x: 5, y: 5 }
  const draft = { tool: 'circle' as const, points: [p, p] }
  const c = slideOverlayContent(slide(), screen, {
    ...source,
    annotations,
    draft,
  })
  expect(c.segments).toEqual([
    20, 20, 40, 20, 40, 20, 40, 60, 40, 60, 20, 60, 20, 60, 20, 20,
  ])
  expect(c.labels).toEqual([{ x: 48, y: 20, text: 'tumour 200 µm²' }])
  // A handle drag shows its shape, stats and handles before it is stored.
  const id = annotations.list()[0]?.id ?? ''
  const edited = slideOverlayContent(slide([0.001, 0.001]), screen, {
    ...source,
    annotations,
    selectedAnnotation: id,
    edit: { id, points: [p, { x: 20, y: 30 }] },
  })
  expect(edited.labels[0]?.text).toBe('tumour 375 µm²')
  expect(edited.handles).toHaveLength(8 * 3)
  expect(edited.handles.slice(0, 3)).toEqual([10, 10, 8])
})

// Review of #919: a bidirectional's label sits 8 css px off the axes'
// crossing, beside its short right arm, anchored away from it.
test('a bidirectional label sits beside its crossing', () => {
  const annotations = new NVSlideAnnotations(() => [0.001, 0.001])
  annotations.add(
    'bidirectional',
    [
      { x: 10, y: 10 },
      { x: 40, y: 10 },
      { x: 35, y: 0 },
      { x: 35, y: 20 },
    ],
    'b',
  )
  const [label] = slideOverlayContent(slide(), screen, {
    ...source,
    measurements: [],
    annotations,
  }).labels
  // Crossing (35, 10) is device (70, 20): the label hangs down-right of it.
  const d = 16 / Math.SQRT2
  expect(label?.x).toBeCloseTo(70 + d, 9)
  expect(label?.y).toBeCloseTo(20 + d, 9)
  expect(label?.anchor).toEqual([0, 0])
  expect(label?.text).toBe('b L: 30.0 µm W: 20.0 µm')
})

test('off-screen line annotations are culled', () => {
  const annotations = new NVSlideAnnotations(() => [0.001, 0.001])
  annotations.add('line', [
    { x: 200, y: 0 },
    { x: 300, y: 0 },
  ])
  // Its box overlaps the view, but the line passes the bottom-left corner.
  annotations.add('line', [
    { x: -10, y: 95 },
    { x: 95, y: 200 },
  ])
  annotations.add('line', [
    { x: 10, y: 10 },
    { x: 20, y: 10 },
  ])
  const c = slideOverlayContent(slide(), screen, {
    ...source,
    measurements: [],
    annotations,
  })
  expect(c.rulers).toHaveLength(1)
})

describe('slideScaleBar', () => {
  test('picks a nice length that fits a quarter of the view', () => {
    // 0.5 um/px at 1 device px per base pixel, 1000 px wide: 100 um = 200 px.
    expect(slideScaleBar(0.0005, 1, 1000)).toEqual({
      lengthPx: 200,
      label: '100 µm',
    })
  })

  test('switches to mm at 1 mm and tracks zoom', () => {
    expect(slideScaleBar(0.0005, 0.05, 1000)).toEqual({
      lengthPx: 200,
      label: '2 mm',
    })
    expect(slideScaleBar(0.0005, 0.1, 1000)?.label).toBe('1 mm')
    expect(slideScaleBar(0.0005, 0.2, 1000)?.label).toBe('500 µm')
  })

  test('a fixed unit labels the bar in it', () => {
    // 0.5 um/px, 1000 px: as auto's 100 um, written 0.1 mm.
    expect(slideScaleBar(0.0005, 1, 1000, 'mm')).toEqual({
      lengthPx: 200,
      label: '0.1 mm',
    })
    expect(slideScaleBar(0.0005, 1, 1000, 'nm')?.label).toBe('100000 nm')
  })

  test('nothing without spacing; metres and kilometres for wide fields', () => {
    expect(slideScaleBar(undefined, 1, 1000)).toBeNull()
    // Sentinel-2: 10 m/px, a 5120 px scene fit to 1280 px.
    expect(slideScaleBar(10000, 0.25, 1280)).toEqual({
      lengthPx: 250,
      label: '10 km',
    })
    expect(slideScaleBar(10, 1, 1000)?.label).toBe('2 m')
  })
})

describe('slideOverlayContent scale bar', () => {
  test('isRulerVisible places it bottom-left in device pixels', () => {
    const { scaleBar } = slideOverlayContent(
      slide([0.01, 0.01]),
      screen,
      source,
      {
        isRulerVisible: true,
      },
    )
    // 0.005 mm per device px, 200 px wide: 0.26 mm fits, so 200 um = 40 px.
    expect(scaleBar).toEqual({
      x: 24,
      y: 176,
      lengthPx: 40,
      thickness: 8,
      label: '200 µm',
    })
  })

  test('rulerUnits reaches the scale bar', () => {
    const { scaleBar } = slideOverlayContent(
      slide([0.01, 0.01]),
      screen,
      source,
      { isRulerVisible: true, rulerUnits: 'mm' },
    )
    expect(scaleBar?.label).toBe('0.2 mm')
  })

  test('off by default and without spacing', () => {
    expect(
      slideOverlayContent(slide([0.01, 0.01]), screen, source).scaleBar,
    ).toBeNull()
    expect(
      slideOverlayContent(slide(), screen, source, { isRulerVisible: true })
        .scaleBar,
    ).toBeNull()
  })
})

// Review of #836: one 0.25 um pixel is 0.0625 µm², not 0.
test('areas below 1 µm² keep two significant digits', () => {
  expect(slideAnnotationText('a', { area: 6.25e-8, unit: 'mm' })).toBe(
    'a 0.063 µm²',
  )
  expect(slideAnnotationText('a', { area: 2e-4, unit: 'mm' })).toBe('a 200 µm²')
})
