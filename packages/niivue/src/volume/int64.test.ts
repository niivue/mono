import { expect, test } from 'bun:test'
import { NiiDataType } from '@/NVConstants'
import { nii2volume } from './NVVolume'
import { nifti1Header } from './utils'

function load(datatypeCode: number, data: BigInt64Array | BigUint64Array) {
  const hdr = nifti1Header([3, data.length, 1, 1, 1, 1, 1, 1])
  hdr.datatypeCode = datatypeCode
  hdr.numBitsPerVoxel = 64
  const { img, hdr: out } = nii2volume(hdr, data.buffer as ArrayBuffer)
  return { type: out.datatypeCode, bits: out.numBitsPerVoxel, img }
}

// float32 would merge 2^24 + 1 with 2^24.
test('int64 and uint64 labels stay exact in 32-bit integers', () => {
  expect(
    load(NiiDataType.DT_INT64, new BigInt64Array([-1n, 16777217n])),
  ).toEqual({
    type: NiiDataType.DT_INT32,
    bits: 32,
    img: new Int32Array([-1, 16777217]),
  })
  expect(
    load(NiiDataType.DT_UINT64, new BigUint64Array([0n, 4294967295n])),
  ).toEqual({
    type: NiiDataType.DT_UINT32,
    bits: 32,
    img: new Uint32Array([0, 4294967295]),
  })
})

test('one value past 32 bits makes the volume float32', () => {
  expect(
    load(NiiDataType.DT_INT64, new BigInt64Array([-1n, 7n, -(2n ** 40n)])).img,
  ).toEqual(new Float32Array([-1, 7, -(2 ** 40)]))
  expect(
    load(NiiDataType.DT_UINT64, new BigUint64Array([7n, 2n ** 63n])).img,
  ).toEqual(new Float32Array([7, 2 ** 63]))
})
