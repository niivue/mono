import { describe, expect, test } from 'bun:test'
import NiiVue from '@/index'
import { createLayer } from '@/mesh/layers'
import {
  buildColorbarLabels,
  type ColorbarLayout,
  colorbarGridLayout,
  colorbarLut,
} from './NVColorbar'

const LAYOUT: ColorbarLayout = {
  margin: 20,
  heightRatio: 1.2,
  gap: 8,
  canvasWidth: 600,
  canvasHeight: 400,
  borderColor: [0, 0, 0, 1],
  fontPx: 0,
}

describe('colorbarGridLayout', () => {
  test('anOriginShiftsTheBarsIntoTheInsetArea', () => {
    const bars = [{ colormapName: 'gray', min: 0, max: 100 }]
    const [plain] = colorbarGridLayout(bars, LAYOUT).rects
    const [moved] = colorbarGridLayout(bars, {
      ...LAYOUT,
      originX: 200,
      originY: 30,
    }).rects
    expect(moved).toEqual({ ...plain, x: plain.x + 200, y: plain.y + 30 })
  })
})

test('aDivergingColorbarGraysTheHiddenValues', () => {
  const nv = new NiiVue({ backend: 'webgl2', isColorbarDiverging: true })
  const layer = createLayer(Float32Array.from([-8, 4]), 2, {
    colormap: 'red',
    colormapNegative: 'blue',
    calMin: 2,
    calMax: 4,
    calMinNeg: -4,
    calMaxNeg: -8,
  })
  nv.model.meshes = [{ layers: [layer], opacity: 1 } as never]
  const bars = nv.model.collectColorbars()
  expect(bars.map((b) => [b.min, b.max])).toEqual([[-8, 4]])
  const lut = colorbarLut(bars[0])
  const at = (v: number) => {
    const i = Math.floor(((v + 8) / 12) * 256) * 4
    return [...lut.subarray(i, i + 3)]
  }
  expect([at(-3.9), at(0), at(1.9)]).toEqual(Array(3).fill([128, 128, 128]))
  const [blue, red] = [at(-7.9), at(3.9)]
  expect(blue[2]).toBeGreaterThan(blue[0])
  expect(red[0]).toBeGreaterThan(red[2])
  layer.isColormapInverted = true
  const [inverted] = nv.model.collectColorbars()
  expect(colorbarLut(inverted)).not.toEqual(lut)

  const text: string[] = []
  buildColorbarLabels(
    [{ ...bars[0], min: -0.3, max: 0.3 }],
    (str) => {
      text.push(str)
      return { data: new Float32Array(0), count: 0 } as never
    },
    LAYOUT,
  )
  expect(text).toContain('0')
  expect(text).not.toContain('-0')
})
