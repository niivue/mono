import { describe, expect, test } from 'bun:test'
import { inflateMrc, readMrc } from './mrc'

interface Spec {
  dims?: number[]
  mode?: number
  le?: boolean
  ints?: Record<number, number>
  floats?: Record<number, number>
}

/** An MRC file with 1 A voxels along every axis unless `spec` says otherwise. */
function mrc(data: ArrayBufferView, spec: Spec = {}): ArrayBuffer {
  const { dims = [2, 1, 1], mode = 2, le = true } = spec
  const bytes = new Uint8Array(1024 + data.byteLength)
  const h = new DataView(bytes.buffer)
  const ints = {
    0: dims[0],
    4: dims[1],
    8: dims[2],
    12: mode,
    28: 10,
    32: 10,
    36: 10,
    ...spec.ints,
  }
  for (const [o, v] of Object.entries(ints)) h.setInt32(+o, v, le)
  const floats = { 40: 10, 44: 10, 48: 10, ...spec.floats }
  for (const [o, v] of Object.entries(floats)) h.setFloat32(+o, v, le)
  bytes.set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), 1024)
  return bytes.buffer
}

describe('readMrc', () => {
  test('big-endian file with permuted axes and a grid start', () => {
    const data = new DataView(new ArrayBuffer(8))
    data.setFloat32(0, 1.5, false)
    data.setFloat32(4, -2, false)
    const image = readMrc(
      mrc(data, {
        le: false,
        // Columns along Z, rows along X, sections along Y.
        ints: { 64: 3, 68: 1, 72: 2, 16: 7, 20: -2, 24: 4 },
        floats: { 40: 10, 44: 20, 48: 30 },
      }),
    )
    expect(Array.from(image.voxels)).toEqual([1.5, -2])
    const angstroms = image.affine.map((r) =>
      r.map((v) => Math.round(v * 1e7) / 1e3),
    )
    expect(angstroms).toEqual([
      [0, 1, 0, -2],
      [0, 0, 2, 8],
      [3, 0, 0, 21],
    ])
  })

  test('IMOD bytes are unsigned and its origin negated unless flagged', () => {
    const data = new Uint8Array([0, 200])
    for (const le of [true, false]) {
      const at = (flags: number) => {
        const file = mrc(data, {
          mode: 0,
          le,
          ints: { 156: flags },
          floats: { 196: -5 },
        })
        // IMOD writes its stamp as ASCII in either byte order.
        new Uint8Array(file, 152, 4).set(new TextEncoder().encode('IMOD'))
        return readMrc(file)
      }
      expect(Array.from(at(0).voxels)).toEqual([0, 200])
      expect(at(0).affine[0][3]).toBeCloseTo(5e-4, 9)
      expect(Array.from(at(5).voxels)).toEqual([0, -56])
      expect(at(5).affine[0][3]).toBeCloseTo(-5e-4, 9)
    }
  })

  test('half floats, subnormal and infinite values included', () => {
    const half = new Uint16Array([0x3c00, 0xc500, 0x0001, 0x7c00])
    expect(
      Array.from(readMrc(mrc(half, { dims: [4, 1, 1], mode: 12 })).voxels),
    ).toEqual([1, -5, 2 ** -24, Number.POSITIVE_INFINITY])
  })

  test('a gzipped file cut short is refused', async () => {
    const whole = mrc(new Float32Array([1, 2]))
    const gzip = (b: ArrayBuffer) =>
      new Response(
        new Blob([b]).stream().pipeThrough(new CompressionStream('gzip')),
      ).arrayBuffer()
    expect(readMrc(await inflateMrc(await gzip(whole))).voxels[1]).toBe(2)
    expect(inflateMrc(await gzip(whole.slice(0, 1028)))).rejects.toThrow(
      'truncated',
    )
  })
})
