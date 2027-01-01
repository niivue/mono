import { beforeAll, describe, expect, spyOn, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { addColormap, idColor, makeLabelLut } from '@/cmap/NVCmaps'
import { log } from '@/logger'
import type { LUT, NVMeshLayer } from '@/NVTypes'
import { devImagePath, niftiBytes } from '@/testing/headless'
import {
  applyLayerColormap,
  compositeLayers,
  createLayer,
  loadLayerFromUrl,
  loadLayersFromOptions,
} from './index'

// A non-label FreeSurfer INT32 volume (version 1, not a label file name).
// Max and sum are its big-endian int32 values (see mgh.test.ts).
const MGZ = devImagePath('volumes/fs/brainmask-int.mgz')

describe('loadLayerFromUrl', () => {
  test('rejectsAnEmptyLabelList', async () => {
    await expect(loadLayerFromUrl([], 3)).rejects.toThrow('at least one url')
  })

  // Issue #427: the volume-format layer path called mgh.read without a name,
  // and mgh's label check ran filename.includes on undefined. The raw INT32
  // buffer was also read as float32 bits instead of converted.
  test('readsAnMgzLayerThatIsNotALabelVolume', async () => {
    const file = new File([readFileSync(MGZ)], 'brainmask-int.mgz')
    const nVert = 256 * 256 * 256
    const layer = await loadLayerFromUrl(file, nVert)
    expect(layer.values.length).toBe(nVert)
    expect(layer.nFrame4D).toBe(1)
    let max = Number.NEGATIVE_INFINITY
    let sum = 0
    // An indexed loop: for...of over 16.7M values costs ~0.3 s.
    const values = layer.values
    for (let i = 0; i < values.length; i++) {
      const v = values[i]
      if (v > max) max = v
      sum += v
    }
    expect(max).toBe(250)
    expect(sum).toBe(109423756)
  })

  // 0.6 demo mesh.layer.voxel: a statistical map painted onto a surface.
  test('samplesAVoxelGridAtVertexPositions', async () => {
    // 2x2x2 grid, 2 frames, value = x + 10 * frame, identity affine.
    const nii = niftiBytes({
      dims: [2, 2, 2, 2],
      datatype: 'float32',
      voxel: (i) => (i % 2) + 10 * Math.floor(i / 8),
    })
    const positions = new Float32Array([
      0, 0, 0, 0.25, 1, 1, 1, 0.5, 0.5, 5, 0, 0,
    ])
    const [layer] = await loadLayersFromOptions(
      [{ url: new File([nii], 'grid.nii') }],
      positions,
    )
    expect(layer.nFrame4D).toBe(2)
    expect(Array.from(layer.values)).toEqual([0, 1, 1, 0, 10, 11, 11, 0])
  })

  test('refusesACiftiIntentWithoutXml', async () => {
    const nii = niftiBytes({
      dims: [10, 1, 1],
      datatype: 'float32',
      voxel: (i) => i,
    })
    new DataView(nii.buffer).setInt16(68, 3006, true) // intent_code: dense scalars
    await expect(
      loadLayersFromOptions(
        [{ url: new File([nii], 'lh.dscalar.nii') }],
        new Float32Array(12 * 3),
      ),
    ).rejects.toThrow('CIFTI-2')
  })

  test('doesNotSampleAPerVertexFileOfTheWrongLength', async () => {
    const nii = niftiBytes({
      dims: [10, 1, 1],
      datatype: 'float32',
      voxel: (i) => i,
    })
    const warn = spyOn(log, 'warn').mockImplementation(() => {})
    const [layer] = await loadLayersFromOptions(
      [{ url: new File([nii], 'lh.nii') }],
      new Float32Array(12 * 3),
    )
    expect(layer.values.length).toBe(10)
    expect(warn).toHaveBeenCalledWith(
      'Volume has 10 voxels but mesh has 12 vertices',
    )
    warn.mockRestore()
  })
})

function layer(
  colormap: string,
  values: number[],
  colormapLabel: LUT | null = null,
): NVMeshLayer {
  const v = Float32Array.from(values)
  return {
    nFrame4D: 1,
    frame4D: 0,
    calMin: 0,
    calMax: 0,
    calMinNeg: NaN,
    calMaxNeg: NaN,
    opacity: 1,
    colormap,
    colormapNegative: '',
    isColormapInverted: false,
    colormapType: 1,
    isTransparentBelowCalMin: true,
    isAdditiveBlend: false,
    isColorbarVisible: true,
    colormapLabel,
    outlineWidth: 0,
    values: v,
    globalMin: Math.min(...values),
    globalMax: Math.max(...values),
  } as NVMeshLayer
}

describe('applyLayerColormap', () => {
  // Test-only colormaps, registered under names no other test uses (the
  // registry is page-wide and has no removal). The log is silenced only while
  // they register.
  beforeAll(() => {
    const logLevel = log.level
    log.setLogLevel('silent')
    addColormap('layerRamp', { R: [0, 255], G: [0, 255], B: [0, 255] })
    // IDs 0..3, with 0 (background) transparent.
    addColormap('layerAtlas', {
      R: [0, 255, 0, 0],
      G: [0, 0, 255, 0],
      B: [0, 0, 0, 255],
      A: [0, 255, 255, 255],
      labels: ['bg', 'a', 'b', 'c'],
    })
    log.setLogLevel(logLevel)
  })

  test('aLabelTableGivesALabelLut', () => {
    const l = applyLayerColormap(layer('layerAtlas', [0, 1, 2, 3]))
    expect(l.colormapLabel).not.toBeNull()
    const lut = l.colormapLabel as LUT
    expect([lut.min, lut.max]).toEqual([0, 3])
    // Label 0 is transparent; label 2 is opaque green.
    expect(lut.lut[3]).toBe(0)
    expect(Array.from(lut.lut.slice(8, 12))).toEqual([0, 255, 0, 255])
  })

  test('theGeneratedPaletteSpansEveryLayerValue', () => {
    // Float IDs past the palette's default 0..255, as in a 360-parcel layer.
    const l = applyLayerColormap(layer('Random', [0, 17, 359]))
    const lut = l.colormapLabel as LUT
    expect(lut.min).toBe(0)
    expect(lut.max).toBeGreaterThanOrEqual(359)
    expect(lut.lut[3]).toBe(0)
  })

  test('aNaNFirstVertexDoesNotShrinkTheGeneratedPalette', () => {
    // globalMin/globalMax are NaN here, so must not size the palette.
    const l = applyLayerColormap(layer('Random', [Number.NaN, 0, 17, 359]))
    expect((l.colormapLabel as LUT).max).toBeGreaterThanOrEqual(359)
  })

  test('aContinuousColormapClearsTheLabelLut', () => {
    const fileLut = makeLabelLut({
      R: [0, 255],
      G: [0, 0],
      B: [0, 0],
      A: [0, 255],
      I: [0, 1],
    })
    const l = applyLayerColormap(layer('layerRamp', [0, 1], fileLut))
    expect(l.colormapLabel).toBeNull()
  })

  test('anUnknownColormapClearsTheLabelLut', () => {
    const l = applyLayerColormap(
      layer(
        'noSuchMap',
        [0, 1],
        makeLabelLut({ R: [0], G: [0], B: [0], A: [0], I: [0] }),
      ),
    )
    expect(l.colormapLabel).toBeNull()
  })
})

test('compositeLayersShowsTheBaseColourUnderAHiddenLabel', () => {
  const lut = makeLabelLut({
    R: [0, 255, 0],
    G: [0, 0, 255],
    B: [0, 0, 0],
    A: [0, 255, 255],
    I: [0, 1, 2],
  })
  const l = layer('', [1, 2], lut)
  l.hiddenLabels = [2]
  const out = new Uint32Array(2)
  compositeLayers(null, [0.5, 0.5, 0.5, 1], [l], out)
  const shown = new Uint32Array(2)
  compositeLayers(null, [0.5, 0.5, 0.5, 1], [], shown)
  expect(out[0]).not.toBe(shown[0])
  expect(out[1]).toBe(shown[1])
})

test('compositeLayersColoursIdsPastTheGeneratedPalette', () => {
  const id = 5_000_003
  const max = 2 ** 32 - 1 // rounds to 2 ** 32 as a float
  const l = applyLayerColormap(layer('Random', [id, max, Number.NaN, 0]))
  l.hiddenLabels = [l.colormapLabel?.max ?? 0]
  const base = new Uint32Array(4)
  compositeLayers(null, [0.5, 0.5, 0.5, 1], [], base)
  const out = new Uint32Array(4)
  compositeLayers(null, [0.5, 0.5, 0.5, 1], [l], out)
  expect([...new Uint8Array(out.buffer, 0, 3)]).toEqual(idColor(id))
  expect([...new Uint8Array(out.buffer, 4, 3)]).toEqual(idColor(4294967040))
  expect(out.slice(2)).toEqual(base.slice(2))
})

describe('compositeLayers window', () => {
  // Which values a 2..4 window leaves at the mesh colour
  const values = [Number.NaN, -9, -3, -1, 0, 1, 2, 3, 4, 9]
  const hidden = (options: Partial<NVMeshLayer>) => {
    const l = { ...layer('viridis', values), calMin: 2, calMax: 4, ...options }
    const out = new Uint32Array(values.length)
    compositeLayers(null, [1, 1, 1, 1], [l], out)
    return values.filter((_, i) => out[i] === 0xffffffff)
  }

  test.each([
    ['min to max', { colormapType: 0 }, [-9, -3, -1, 0, 1]],
    ['translucent', { colormapType: 2 }, [-9, -3, -1, 0]],
    ['clamped', { colormapType: 0, isTransparentBelowCalMin: false }, []],
    [
      'clamped, no data at 0',
      {
        colormapType: 0,
        isTransparentBelowCalMin: false,
        isZeroTransparent: true,
      },
      [0],
    ],
    ['above', { isTransparentAboveCalMax: true }, [-9, -3, -1, 0, 1, 9]],
    [
      'above, two colormaps',
      { isTransparentAboveCalMax: true, colormapNegative: 'winter' },
      [-9, -1, 0, 1, 9],
    ],
  ])('%s', (_name, options, expected) => {
    expect(hidden(options)).toEqual([Number.NaN, ...expected])
  })

  test('aNaNFirstVertexKeepsTheDataRange', () => {
    const l = createLayer(Float32Array.from([Number.NaN, 3, 1]), 3)
    expect([l.calMin, l.calMax]).toEqual([1, 3])
  })

  test.each([
    // As float32, 0.1 is a little more than the number 0.1 and 0.7 a little less
    ['one colormap', { calMin: -0.1, calMax: 0.1 }, 0.1],
    ['two', { calMin: 0.7, calMax: 1, colormapNegative: 'winter' }, 0.7],
  ])('a value at a typed limit is drawn, %s', (_name, options, limit) => {
    const l = createLayer(Float32Array.from([-limit, limit]), 2, {
      isTransparentAboveCalMax: true,
      opacity: 1,
      ...options,
    })
    const out = new Uint32Array(2)
    compositeLayers(null, [1, 1, 1, 1], [l], out)
    expect([...out]).not.toContain(0xffffffff)
  })
})
