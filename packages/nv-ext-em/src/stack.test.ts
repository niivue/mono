import { describe, expect, test } from 'bun:test'
import { naturalOrder, stackSlices } from './stack'

/** A 2x1 uint8 TIFF. */
function tiff(name: string, pixels: [number, number]): File {
  const tags = [
    [256, 2],
    [257, 1],
    [258, 8],
    [259, 1],
    [262, 1],
    [273, 8],
    [277, 1],
    [278, 1],
    [279, 2],
  ]
  const h = new DataView(new ArrayBuffer(10 + 2 + tags.length * 12 + 4))
  h.setUint32(0, 0x49492a00)
  h.setUint32(4, 10, true)
  h.setUint8(8, pixels[0])
  h.setUint8(9, pixels[1])
  h.setUint16(10, tags.length, true)
  tags.forEach(([tag, value], i) => {
    const at = 12 + i * 12
    h.setUint16(at, tag, true)
    h.setUint16(at + 2, 4, true)
    h.setUint32(at + 4, 1, true)
    h.setUint32(at + 8, value, true)
  })
  return new File([h.buffer as ArrayBuffer], name)
}

const spacingUm: [number, number, number] = [0.5, 0.5, 2]

describe('stackSlices', () => {
  test('keeps slice order, upright, at the stated spacing', async () => {
    const slices = naturalOrder([
      tiff('z10.tif', [5, 6]),
      tiff('z8.tif', [1, 2]),
      tiff('z9.tif', [3, 4]),
    ])
    const nifti = new DataView(
      await (await stackSlices(slices, { spacingUm })).arrayBuffer(),
    )
    expect([42, 44, 46].map((o) => nifti.getInt16(o, true))).toEqual([2, 1, 3])
    expect(Array.from(new Uint8Array(nifti.buffer, 352))).toEqual([
      1, 2, 3, 4, 5, 6,
    ])
    const sform = Array.from({ length: 12 }, (_, i) =>
      nifti.getFloat32(280 + i * 4, true),
    )
    expect(sform).toEqual([0.5, 0, 0, -0.25, 0, -0.5, 0, 0, 0, 0, -2, 2])
  })

  test('refuses a gap in the numbering and a slice of another kind', () => {
    const a = tiff('s_01_x3.tif', [1, 2])
    expect(
      stackSlices(
        [a, tiff('s_02_x3.tif', [1, 2]), tiff('s_04_x3.tif', [1, 2])],
        {
          spacingUm,
        },
      ),
    ).rejects.toThrow('s_02_x3.tif is followed by s_04_x3.tif')
    expect(stackSlices([a, a], { spacingUm })).rejects.toThrow('more than once')
  })
})
