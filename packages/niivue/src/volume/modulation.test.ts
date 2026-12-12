import { describe, expect, test } from 'bun:test'
import type { NIFTIHeader, NVImage } from '@/NVTypes'
import { makeMockVolume, makeNiftiHeader } from '@/testing/volumeFixtures'
import { markVolumeDataChanged } from './dataVersion'
import {
  computeModulationData,
  computeModulationWeights,
  modulationFitsTextureLimit,
} from './modulation'

const makeHeader = (overrides: Partial<NIFTIHeader> = {}) =>
  makeNiftiHeader({ dims: [3, 2, 2, 2, 1, 1, 1, 1], ...overrides })

const makeVolume = (overrides: Partial<NVImage> = {}) =>
  makeMockVolume(overrides, [2, 2, 2])

describe('computeModulationData', () => {
  test('noModulationImage_setsNull', () => {
    const vol = makeVolume({ modulationImage: '' })
    computeModulationData([vol])
    expect(vol._modulationData).toBeNull()
  })

  test('undefinedModulationImage_setsNull', () => {
    const vol = makeVolume({ modulationImage: undefined })
    computeModulationData([vol])
    expect(vol._modulationData).toBeNull()
  })

  test('validModulation_producesNormalizedValues', () => {
    // Modulation source: values 0..7, calMin=0, calMax=7
    const modImg = new Float32Array([0, 1, 2, 3, 4, 5, 6, 7])
    const modVol = makeVolume({
      id: 'mod1',
      img: modImg,
      calMin: 0,
      calMax: 7,
      frame4D: 0,
    })
    // Target vol references modVol. computeModulationData only serves RGB/RGBA
    // (V1) targets, so the target must carry an RGBA datatype (2304).
    const targetVol = makeVolume({
      id: 'target',
      modulationImage: 'mod1',
      hdr: makeHeader({ datatypeCode: 2304 }),
    })
    computeModulationData([targetVol, modVol])
    expect(targetVol._modulationData).not.toBeNull()
    const data = targetVol._modulationData ?? new Float32Array(0)
    expect(data.length).toBe(8)
    // First voxel: (0 - 0) / 7 = 0
    expect(data[0]).toBeCloseTo(0, 5)
    // Last voxel: (7 - 0) / 7 = 1
    expect(data[7]).toBeCloseTo(1, 5)
    // Mid voxel: (3 - 0) / 7 ≈ 0.4286
    expect(data[3]).toBeCloseTo(3 / 7, 4)
  })

  // A saved document can restore frame4D past the data; the voxels that do
  // exist keep their weights, the missing ones read as 0.
  test('modulatorShorterThanFrame_keepsInRangeVoxels', () => {
    const modVol = makeVolume({
      id: 'mod1',
      img: new Float32Array([1, 2, 3, 4, 5, 6]),
      calMin: -7,
      calMax: 7,
    })
    const targetVol = makeVolume({
      id: 'target',
      modulationImage: 'mod1',
      hdr: makeHeader({ datatypeCode: 2304 }),
    })
    computeModulationData([targetVol, modVol])
    const data = Array.from(targetVol._modulationData ?? [])
    expect(data[0]).toBeCloseTo(8 / 14, 5)
    expect(data[5]).toBeCloseTo(13 / 14, 5)
    expect(data.slice(6)).toEqual([0.5, 0.5])
  })

  test('negativeColormapModulator_weightsNegativesByMagnitude', () => {
    const modVol = makeVolume({
      id: 'mod1',
      img: new Float32Array([-4, -2, -1, 0, 1, 2, 4, 8]),
      calMin: 0,
      calMax: 4,
      colormapNegative: 'winter',
    })
    const targetVol = makeVolume({
      id: 'target',
      modulationImage: 'mod1',
      hdr: makeHeader({ datatypeCode: 2304 }),
    })
    computeModulationData([targetVol, modVol])
    expect(Array.from(targetVol._modulationData ?? [])).toEqual([
      1, 0.5, 0.25, 0, 0.25, 0.5, 1, 1,
    ])
  })

  test('modulationImageNotFound_setsNull', () => {
    const vol = makeVolume({ modulationImage: 'nonexistent' })
    computeModulationData([vol])
    expect(vol._modulationData).toBeNull()
  })

  // Every GPU update recomputes modulation data. The RGBA upload cache keys
  // on the array's identity, so an unchanged modulator must keep the array,
  // and only a real change may replace it.
  function rgbaPair() {
    const modImg = new Float32Array([0, 1, 2, 3, 4, 5, 6, 7])
    const modVol = makeVolume({ id: 'mod1', img: modImg, calMin: 0, calMax: 7 })
    const targetVol = makeVolume({
      id: 'target',
      modulationImage: 'mod1',
      hdr: makeHeader({ datatypeCode: 2304 }),
    })
    computeModulationData([targetVol, modVol])
    return { modImg, modVol, targetVol, first: targetVol._modulationData }
  }

  test('unchangedModulator_keepsTheArray', () => {
    const { modVol, targetVol, first } = rgbaPair()
    computeModulationData([targetVol, modVol])
    expect(targetVol._modulationData).toBe(first)
  })

  test('inPlaceModulatorEdit_withDataVersionBump_recomputes', () => {
    const { modImg, modVol, targetVol, first } = rgbaPair()
    modImg.set([7, 6, 5, 4, 3, 2, 1, 0])
    computeModulationData([targetVol, modVol])
    // Not reported: still the cached array.
    expect(targetVol._modulationData).toBe(first)
    markVolumeDataChanged(modVol)
    computeModulationData([targetVol, modVol])
    const second = targetVol._modulationData ?? new Float32Array(0)
    expect(second).not.toBe(first)
    expect(second[0]).toBeCloseTo(1, 5)
  })

  test('modulatorWindowChange_recomputes', () => {
    const { modVol, targetVol, first } = rgbaPair()
    modVol.calMax = 14
    computeModulationData([targetVol, modVol])
    const second = targetVol._modulationData ?? new Float32Array(0)
    expect(second).not.toBe(first)
    expect(second[7]).toBeCloseTo(0.5, 5)
  })
})

describe('computeModulationWeights', () => {
  test('noModulationImage_setsNull', () => {
    const vol = makeVolume({ modulationImage: '' })
    computeModulationWeights([vol])
    expect(vol._modulationWeight).toBeNull()
    expect(vol._modulationWeightKey).toBeUndefined()
  })

  test('validModulation_producesNativeOrderWindowedWeights', () => {
    // Modulation source 0..7, windowed by calMin=0/calMax=7 -> 0..1.
    const modImg = new Float32Array([0, 1, 2, 3, 4, 5, 6, 7])
    const modVol = makeVolume({ id: 'mod1', img: modImg, calMin: 0, calMax: 7 })
    const targetVol = makeVolume({ id: 'target', modulationImage: 'mod1' })
    computeModulationWeights([targetVol, modVol])
    const w = targetVol._modulationWeight
    expect(w).not.toBeNull()
    expect(w?.length).toBe(8)
    // Native order (no RAS reorder), so weight[i] tracks modImg[i] directly.
    expect(w?.[0]).toBeCloseTo(0, 5)
    expect(w?.[3]).toBeCloseTo(3 / 7, 5)
    expect(w?.[7]).toBeCloseTo(1, 5)
  })

  test('windowClamps_outsideRangeTo0and1', () => {
    const modImg = new Float32Array([-5, 0, 1, 2, 3, 4, 10, 20])
    const modVol = makeVolume({ id: 'mod1', img: modImg, calMin: 0, calMax: 4 })
    const targetVol = makeVolume({ id: 'target', modulationImage: 'mod1' })
    computeModulationWeights([targetVol, modVol])
    const w = targetVol._modulationWeight ?? new Float32Array(0)
    expect(w[0]).toBe(0) // below calMin clamps to 0
    expect(w[6]).toBe(1) // above calMax clamps to 1
    expect(w[3]).toBeCloseTo(2 / 4, 5)
  })

  test('modulateAlphaExponent_appliesPow', () => {
    const modImg = new Float32Array([0, 1, 2, 3, 4, 5, 6, 7])
    const modVol = makeVolume({ id: 'mod1', img: modImg, calMin: 0, calMax: 7 })
    const targetVol = makeVolume({
      id: 'target',
      modulationImage: 'mod1',
      modulateAlpha: 2,
    })
    computeModulationWeights([targetVol, modVol])
    const w = targetVol._modulationWeight ?? new Float32Array(0)
    // weight = (i/7)^2
    expect(w[3]).toBeCloseTo((3 / 7) ** 2, 5)
    expect(w[7]).toBeCloseTo(1, 5)
  })

  test('cachesByKey_skipsRecompute', () => {
    const modImg = new Float32Array([0, 1, 2, 3, 4, 5, 6, 7])
    const modVol = makeVolume({ id: 'mod1', img: modImg, calMin: 0, calMax: 7 })
    const targetVol = makeVolume({ id: 'target', modulationImage: 'mod1' })
    computeModulationWeights([targetVol, modVol])
    const first = targetVol._modulationWeight
    computeModulationWeights([targetVol, modVol])
    expect(targetVol._modulationWeight).toBe(first) // same reference (cached)
  })

  test('negativeValues_weightedByMagnitude_onlyWithNegativeColormap', () => {
    // A two-sided threshold map: -4 passes a threshold of 4 as surely as +4.
    const modImg = new Float32Array([-8, -4, -2, 0, 2, 4, 8, -1])
    const modVol = makeVolume({ id: 'mod1', img: modImg, calMin: 0, calMax: 4 })
    const targetVol = makeVolume({ id: 'target', modulationImage: 'mod1' })
    computeModulationWeights([targetVol, modVol])
    expect(Array.from(targetVol._modulationWeight ?? [])).toEqual([
      0, 0, 0, 0, 0.5, 1, 1, 0,
    ])
    // Setting the negative colormap must invalidate the cached weight.
    modVol.colormapNegative = 'winter'
    computeModulationWeights([targetVol, modVol])
    expect(Array.from(targetVol._modulationWeight ?? [])).toEqual([
      1, 1, 0.5, 0, 0.5, 1, 1, 0.25,
    ])
  })

  test('negativeValues_useTheExplicitNegativeWindow', () => {
    const modImg = new Float32Array([-8, -6, -4, -2, 0, 2, 4, 8])
    const modVol = makeVolume({
      id: 'mod1',
      img: modImg,
      calMin: 0,
      calMax: 4,
      colormapNegative: 'winter',
      calMinNeg: -4,
      calMaxNeg: -8,
    })
    const targetVol = makeVolume({
      id: 'target',
      modulationImage: 'mod1',
      modulateAlpha: 2,
    })
    computeModulationWeights([targetVol, modVol])
    expect(Array.from(targetVol._modulationWeight ?? [])).toEqual([
      1, 0.25, 0, 0, 0, 0.25, 1, 1,
    ])
  })

  test('modulationImageNotFound_setsNull', () => {
    const vol = makeVolume({ modulationImage: 'nonexistent' })
    computeModulationWeights([vol])
    expect(vol._modulationWeight).toBeNull()
  })

  test('sameLengthBufferSwap_recomputes (audit P2 cache key)', () => {
    const modVol = makeVolume({
      id: 'mod1',
      img: new Float32Array([0, 1, 2, 3, 4, 5, 6, 7]),
      calMin: 0,
      calMax: 7,
    })
    const targetVol = makeVolume({ id: 'target', modulationImage: 'mod1' })
    computeModulationWeights([targetVol, modVol])
    const first = targetVol._modulationWeight
    // Replace the modulator data with a DIFFERENT same-length buffer.
    modVol.img = new Float32Array([7, 6, 5, 4, 3, 2, 1, 0])
    computeModulationWeights([targetVol, modVol])
    const second = targetVol._modulationWeight ?? new Float32Array(0)
    expect(second).not.toBe(first) // recomputed (buffer identity in key)
    expect(second[0]).toBeCloseTo(1, 5) // reflects the new data, not stale
  })

  test('inPlaceEdit_withDataVersionBump_recomputes', () => {
    // updateVolumeData / isDirty edit the modulator's img in place: the buffer
    // identity, offset and length all stay the same, so only _dataVersion
    // tells the cache the values changed.
    const modImg = new Float32Array([0, 1, 2, 3, 4, 5, 6, 7])
    const modVol = makeVolume({ id: 'mod1', img: modImg, calMin: 0, calMax: 7 })
    const targetVol = makeVolume({ id: 'target', modulationImage: 'mod1' })
    computeModulationWeights([targetVol, modVol])
    const first = targetVol._modulationWeight
    const firstKey = targetVol._modulationWeightKey
    expect(first?.[0]).toBeCloseTo(0, 5)

    modImg.set([7, 6, 5, 4, 3, 2, 1, 0])
    markVolumeDataChanged(modVol)
    computeModulationWeights([targetVol, modVol])
    const second = targetVol._modulationWeight ?? new Float32Array(0)
    expect(second).not.toBe(first)
    expect(targetVol._modulationWeightKey).not.toBe(firstKey)
    expect(second[0]).toBeCloseTo(1, 5)
    expect(second[7]).toBeCloseTo(0, 5)
  })

  test('nanWindow_yieldsFiniteWeights (audit P3 NaN guard)', () => {
    const modVol = makeVolume({
      id: 'mod1',
      img: new Float32Array([0, 1, 2, 3, 4, 5, 6, 7]),
      calMin: Number.NaN,
      calMax: Number.NaN,
    })
    const targetVol = makeVolume({ id: 'target', modulationImage: 'mod1' })
    computeModulationWeights([targetVol, modVol])
    const w = targetVol._modulationWeight ?? new Float32Array(0)
    expect(w.every((x) => Number.isFinite(x))).toBe(true)
    expect(w[0]).toBe(1) // NaN window -> fully visible, not NaN
  })

  test('nanVoxel_finiteWindow_yieldsZeroNotNaN (audit2 P2 NaN voxel)', () => {
    // Finite window, but some voxels are NaN (processed/masked float overlay).
    const modVol = makeVolume({
      id: 'mod1',
      img: new Float32Array([0, Number.NaN, 2, 3, Number.NaN, 5, 6, 7]),
      calMin: 0,
      calMax: 7,
    })
    const targetVol = makeVolume({ id: 'target', modulationImage: 'mod1' })
    computeModulationWeights([targetVol, modVol])
    const w = targetVol._modulationWeight ?? new Float32Array(0)
    expect(w.every((x) => Number.isFinite(x))).toBe(true)
    expect(w[1]).toBe(0) // NaN voxel -> 0 (transparent), not NaN
    expect(w[4]).toBe(0)
    expect(w[7]).toBeCloseTo(1, 5) // finite voxels still correct
  })

  test('labelTarget_skipped (audit2 P3 label gating)', () => {
    const modVol = makeVolume({
      id: 'mod1',
      img: new Float32Array([0, 1, 2, 3, 4, 5, 6, 7]),
      calMin: 0,
      calMax: 7,
    })
    // Label/atlas target: colormap prepass ignores modulation, so no weight.
    const labelTarget = makeVolume({
      id: 'target',
      modulationImage: 'mod1',
      colormapLabel: {
        lut: new Uint8ClampedArray([0, 0, 0, 0]),
        min: 0,
        max: 0,
      },
    })
    computeModulationWeights([labelTarget, modVol])
    expect(labelTarget._modulationWeight).toBeNull()
  })

  test('rgbaTarget_skippedByWeightsPath (audit P3 datatype gating)', () => {
    const modVol = makeVolume({
      id: 'mod1',
      img: new Float32Array([0, 1, 2, 3, 4, 5, 6, 7]),
      calMin: 0,
      calMax: 7,
    })
    // RGBA target (datatypeCode 2304) uses the CPU _modulationData path instead.
    const rgbaTarget = makeVolume({
      id: 'target',
      modulationImage: 'mod1',
      hdr: makeHeader({ datatypeCode: 2304 }),
    })
    computeModulationWeights([rgbaTarget, modVol])
    expect(rgbaTarget._modulationWeight).toBeNull()
  })

  test('scalarTarget_skippedByDataPath (audit P3 datatype gating)', () => {
    const modVol = makeVolume({
      id: 'mod1',
      img: new Float32Array([0, 1, 2, 3, 4, 5, 6, 7]),
      calMin: 0,
      calMax: 7,
    })
    // Scalar (float32) target uses the GPU _modulationWeight path, not _modulationData.
    const scalarTarget = makeVolume({ id: 'target', modulationImage: 'mod1' })
    computeModulationData([scalarTarget, modVol])
    expect(scalarTarget._modulationData).toBeNull()
  })
})

describe('modulationFitsTextureLimit', () => {
  const mod = {
    weight: new Float32Array(1),
    dims: [128, 64, 32] as [number, number, number],
    mtx: new Float32Array(16),
    mode: 1,
    key: 'test',
  }

  test('accepts null and grids at the device limit', () => {
    expect(modulationFitsTextureLimit(null, 128)).toBe(true)
    expect(modulationFitsTextureLimit(mod, 128)).toBe(true)
  })

  test('rejects a grid with an oversized dimension', () => {
    expect(modulationFitsTextureLimit(mod, 127)).toBe(false)
  })
})
