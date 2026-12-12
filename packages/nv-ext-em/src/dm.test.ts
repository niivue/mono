import { describe, expect, test } from 'bun:test'
import { readDm } from './dm'

type Tags = { [name: string]: Tags | number | string | Int16Array }

/** A DM3 or DM4 file holding `tags`; unnamed entries use numeric keys. */
function dm(version: 3 | 4, tags: Tags): ArrayBuffer {
  const bytes: number[] = []
  const be = (value: number, size: number) => {
    for (let i = size - 1; i >= 0; i--)
      bytes.push(Math.floor(value / 256 ** i) % 256)
  }
  const word = (value: number) => be(value, version === 4 ? 8 : 4)
  const info = (...values: number[]) => {
    be(0x25252525, 4)
    word(values.length)
    values.forEach(word)
  }
  const raw = (v: ArrayBufferView) =>
    bytes.push(...new Uint8Array(v.buffer, v.byteOffset, v.byteLength))
  const group = (t: Tags) => {
    be(0, 2)
    word(Object.keys(t).length)
    for (const [key, v] of Object.entries(t)) {
      const name = /^\d+$/.test(key) ? '' : key
      const isGroup = typeof v === 'object' && !(v instanceof Int16Array)
      be(isGroup ? 20 : 21, 1)
      be(name.length, 2)
      bytes.push(...new TextEncoder().encode(name))
      if (version === 4) be(0, 8)
      if (isGroup) group(v as Tags)
      else if (typeof v === 'number') {
        info(7)
        raw(new Float64Array([v]))
      } else if (typeof v === 'string') {
        info(20, 4, v.length)
        raw(Uint16Array.from(v, (c) => c.charCodeAt(0)))
      } else {
        info(20, 2, (v as Int16Array).length)
        raw(v as Int16Array)
      }
    }
  }
  be(version, 4)
  word(0)
  be(1, 4) // little-endian values
  group(tags)
  return new Uint8Array(bytes).buffer
}

const axis = (Scale: number, Units: string, Origin = 0) => ({
  Origin,
  Scale,
  Units,
})

const image = (data: number[], dims: number[], axes: Tags[]): Tags => ({
  ImageData: {
    Calibrations: {
      Brightness: axis(2, '', 10),
      Dimension: Object.fromEntries(axes.entries()),
    },
    Data: new Int16Array(data),
    DataType: 1,
    Dimensions: Object.fromEntries(dims.entries()),
  },
})

const thumbnail = image([9, 9], [2, 1], [axis(1, ''), axis(1, '')])
const spectrum = image([1, 2], [2, 1], [axis(1, 'eV'), axis(1, '')])

describe.each([3, 4] as const)('readDm, DM%d', (version) => {
  test('skips the thumbnail and a spectrum; keeps size, place and units', () => {
    const volume = image(
      [1, 2, 3, 4, 5, 6, 7, 8],
      [2, 2, 2],
      [axis(500, 'pm', 1), axis(2, 'nm'), axis(0.05, 'µm')],
    )
    const m = readDm(
      dm(version, {
        ImageList: { 0: thumbnail, 1: spectrum, 2: volume },
        Thumbnails: { 0: { ImageIndex: 0 } },
      }),
    )
    expect(Array.from(m.voxels)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    expect(m.frames).toBeUndefined()
    const expected = [
      [5e-4, 0, 0, -5e-4],
      [0, -2e-3, 0, 0],
      [0, 0, -0.05, 0],
    ].flat()
    m.affine.flat().forEach((v, i) => {
      expect(v).toBeCloseTo(expected[i], 9)
    })
    expect([m.slope, m.intercept]).toEqual([2, -20])
  })

  test('a third axis that is not a length is a series, not depth', () => {
    const series = image(
      [1, 2, 3, 4],
      [2, 1, 2],
      [axis(1, 'nm'), axis(1, 'nm'), axis(1, 's')],
    )
    expect(readDm(dm(version, { ImageList: { 0: series } })).frames).toBe(2)
  })

  test('refuses a file of spectra, and a damaged one', () => {
    const file = dm(version, { ImageList: { 0: spectrum } })
    expect(() => readDm(file)).toThrow('spectrum')
    expect(() => readDm(file.slice(0, file.byteLength - 8))).toThrow('damaged')
  })
})
