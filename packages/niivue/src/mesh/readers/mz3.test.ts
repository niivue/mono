import { describe, expect, test } from 'bun:test'
import type { LUT } from '@/NVTypes'
import { read } from './mz3'

function makeRgbaScalarMz3(
  nvert: number,
  frames: number[][],
  rgbs: [number, number, number][],
): ArrayBuffer {
  const attr = 4 | 8 // isRGBA | isSCALAR
  const buf = new ArrayBuffer(16 + nvert * 4 + nvert * frames.length * 4)
  const dv = new DataView(buf)
  dv.setUint16(0, 23117, true)
  dv.setUint16(2, attr, true)
  dv.setUint32(4, 0, true)
  dv.setUint32(8, nvert, true)
  dv.setUint32(12, 0, true)
  const u8 = new Uint8Array(buf, 16, nvert * 4)
  for (let v = 0; v < nvert; v++) {
    const [r, g, b] = rgbs[v]
    u8[v * 4] = r
    u8[v * 4 + 1] = g
    u8[v * 4 + 2] = b
    u8[v * 4 + 3] = 128 // input alpha is ignored; label LUT uses 255
  }
  const f32 = new Float32Array(buf, 16 + nvert * 4, nvert * frames.length)
  for (let f = 0; f < frames.length; f++) {
    for (let v = 0; v < nvert; v++) {
      f32[f * nvert + v] = frames[f][v]
    }
  }
  return buf
}

describe('mz3 label table extraction', () => {
  test('keeps first vertex color, numeric order, gaps, alpha=255, and first frame only', async () => {
    const frame0 = [10, 2, -1, 10, 5.5, 2, 1005]
    const frame1 = [3, 3, 3, 3, 3, 3, 3]
    const rgbs: [number, number, number][] = [
      [10, 20, 30], // v0: first id=10
      [40, 50, 60], // v1: first id=2
      [1, 2, 3], // v2: negative (ignored)
      [200, 210, 220], // v3: repeat id=10 (must not overwrite v0)
      [4, 5, 6], // v4: fractional (ignored)
      [230, 240, 250], // v5: repeat id=2 (must not overwrite v1)
      [70, 80, 90], // v6: sparse id=1005
    ]
    const res = await read(makeRgbaScalarMz3(7, [frame0, frame1], rgbs), 7)
    const lut = res.colormapLabel as LUT | undefined
    expect(lut).toBeDefined()
    expect(lut?.min).toBe(2)
    expect(lut?.max).toBe(1005)
    // id=2 at offset 0 -> v1 color
    expect(Array.from(lut?.lut.slice(0, 4) ?? [])).toEqual([40, 50, 60, 255])
    // gap id=3 at offset 1 -> zeroed
    expect(Array.from(lut?.lut.slice(4, 8) ?? [])).toEqual([0, 0, 0, 0])
    // id=10 at offset 8 -> v0 color
    expect(Array.from(lut?.lut.slice(8 * 4, 9 * 4) ?? [])).toEqual([
      10, 20, 30, 255,
    ])
    // id=1005 at offset 1003 -> v6 color
    expect(Array.from(lut?.lut.slice(1003 * 4, 1004 * 4) ?? [])).toEqual([
      70, 80, 90, 255,
    ])
    expect(lut?.labels?.[0]).toBe('2')
    expect(lut?.labels?.[1]).toBe('?')
    expect(lut?.labels?.[8]).toBe('10')
    expect(lut?.labels?.[1003]).toBe('1005')
  })

  test('preserves embedded JSON lookup table', async () => {
    const json = JSON.stringify({
      R: [0, 12, 34],
      G: [0, 56, 78],
      B: [0, 90, 123],
      A: [0, 255, 200],
      I: [0, 1, 4],
      labels: ['bg', 'one', 'four'],
    })
    const jsonBytes = new TextEncoder().encode(json)
    const nvert = 4
    const buf = new ArrayBuffer(16 + jsonBytes.length + nvert * 4)
    const dv = new DataView(buf)
    dv.setUint16(0, 23117, true)
    dv.setUint16(2, 8 | 64, true)
    dv.setUint32(4, 0, true)
    dv.setUint32(8, nvert, true)
    dv.setUint32(12, jsonBytes.length, true)
    new Uint8Array(buf, 16, jsonBytes.length).set(jsonBytes)
    for (let v = 0; v < nvert; v++) {
      dv.setFloat32(16 + jsonBytes.length + v * 4, v, true)
    }
    const res = await read(buf, nvert)
    const lut = res.colormapLabel as LUT | undefined
    expect(lut?.min).toBe(0)
    expect(lut?.max).toBe(4)
    expect(lut?.labels).toEqual(['bg', 'one', '?', '?', 'four'])
  })
})
