import { describe, expect, test } from 'bun:test'
import { NiiDataType, NiiIntentCode } from '@/NVConstants'
import type { NVImage } from '@/NVTypes'
import {
  isNearestVolume,
  isSmoothReslice,
  sliceInterpolation,
} from './interpolation'

function vol(opts: {
  intent?: number
  datatype?: number
  label?: boolean
  nearest?: boolean
  opacity?: number
  visible?: boolean
}): NVImage {
  return {
    hdr: {
      intent_code: opts.intent ?? 0,
      datatypeCode: opts.datatype ?? NiiDataType.DT_FLOAT32,
    },
    colormapLabel: opts.label ? { lut: new Uint8ClampedArray(4) } : null,
    isNearestInterpolation: opts.nearest,
    opacity: opts.opacity,
    visible: opts.visible,
  } as unknown as NVImage
}

const LABEL = NiiIntentCode.NIFTI_INTENT_LABEL

describe('isNearestVolume', () => {
  test('continuous data is linear', () => {
    expect(isNearestVolume(vol({}))).toBe(false)
  })
  test('label intent is nearest', () => {
    expect(isNearestVolume(vol({ intent: LABEL }))).toBe(true)
  })
  test('label colormap is nearest', () => {
    expect(isNearestVolume(vol({ label: true }))).toBe(true)
  })
  test('explicit setting overrides the header', () => {
    expect(isNearestVolume(vol({ intent: LABEL, nearest: false }))).toBe(false)
    expect(isNearestVolume(vol({ nearest: true }))).toBe(true)
  })
})

describe('sliceInterpolation', () => {
  test('resolves background and overlays independently', () => {
    expect(
      sliceInterpolation([vol({}), vol({ intent: LABEL })], false),
    ).toEqual({ background: false, overlay: true })
  })
  test('any visible categorical overlay makes the shared overlay nearest', () => {
    const overlays = [vol({}), vol({ label: true })]
    expect(sliceInterpolation([vol({}), ...overlays], false).overlay).toBe(true)
  })
  test('hidden overlays and PAQD volumes do not count', () => {
    const hidden = vol({ intent: LABEL, opacity: 0 })
    const toggledOff = vol({ intent: LABEL, opacity: 1, visible: false })
    const paqd = vol({ intent: LABEL, datatype: NiiDataType.DT_RGBA32 })
    expect(
      sliceInterpolation([vol({}), hidden, toggledOff, paqd], false).overlay,
    ).toBe(false)
  })
  test('the scene-wide flag forces nearest', () => {
    expect(sliceInterpolation([vol({})], true)).toEqual({
      background: true,
      overlay: true,
    })
  })
})

test('isSmoothReslice blends only continuous data off the output grid', () => {
  const smooth = (
    dims: number[],
    mtx: number[],
    opts: Parameters<typeof vol>[0] = {},
    forceNearest = false,
  ) => {
    const v = vol(opts)
    v.hdr.dims = [3, ...dims, 1, 1, 1, 1]
    const base = { dimsRAS: [3, 256, 256, 256] } as unknown as NVImage
    return isSmoothReslice(v, base, mtx, forceNearest)
  }
  const same = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]
  const flippedAndSwapped = [0, -1, 0, 1, 1, 0, 0, 0, 0, 0, 1, 0]
  const halfVoxel = [1, 0, 0, 0.5 / 256, 0, 1, 0, 0, 0, 0, 1, 0]
  // Aligned at the first voxel, half a voxel off by the last.
  const drifting = [1 + 0.5 / 255, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]
  const full = [256, 256, 256]
  expect(smooth(full, same)).toBe(false)
  expect(smooth(full, flippedAndSwapped)).toBe(false)
  expect(smooth(full, halfVoxel)).toBe(true)
  expect(smooth(full, drifting)).toBe(true)
  const coarse = [128, 128, 128]
  expect(smooth(coarse, same)).toBe(true)
  expect(smooth(coarse, same, {}, true)).toBe(false)
  expect(smooth(coarse, same, { intent: LABEL })).toBe(false)
  // `false` asks for linear slices, not blended label IDs.
  expect(smooth(coarse, same, { label: true, nearest: false })).toBe(false)
})
