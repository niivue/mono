import { describe, expect, test } from 'bun:test'
import {
  clampCinematicOptions,
  clampCrosscutWidth,
  clampFinite,
  clampSampleRate,
  GAMMA_RANGE,
  invGamma,
  isPaqd,
  LOD_BRIGHTNESS_RANGE,
  LOD_OPACITY_RANGE,
  lodGammaExponent,
  lodOpacityScale,
  NiiDataType,
  NiiIntentCode,
  nextSliceType,
  normalizeRotation2D,
  normalizeVolumeRenderMode,
  SLICE_TYPE,
  sliceTypeDim,
  VOLUME_DEFAULTS,
  VOLUME_RENDER_MODE,
} from './NVConstants'

describe('isPaqd', () => {
  test('labelAndRGBA32_returnsTrue', () => {
    expect(
      isPaqd({
        intent_code: NiiIntentCode.NIFTI_INTENT_LABEL,
        datatypeCode: NiiDataType.DT_RGBA32,
      }),
    ).toBe(true)
  })

  test('wrongIntent_returnsFalse', () => {
    expect(
      isPaqd({
        intent_code: NiiIntentCode.NIFTI_INTENT_NONE,
        datatypeCode: NiiDataType.DT_RGBA32,
      }),
    ).toBe(false)
  })

  test('wrongDatatype_returnsFalse', () => {
    expect(
      isPaqd({
        intent_code: NiiIntentCode.NIFTI_INTENT_LABEL,
        datatypeCode: NiiDataType.DT_FLOAT32,
      }),
    ).toBe(false)
  })
})

describe('sliceTypeDim', () => {
  test('axial_returns2', () => {
    expect(sliceTypeDim(SLICE_TYPE.AXIAL)).toBe(2)
  })

  test('coronal_returns1', () => {
    expect(sliceTypeDim(SLICE_TYPE.CORONAL)).toBe(1)
  })

  test('sagittal_returns0', () => {
    expect(sliceTypeDim(SLICE_TYPE.SAGITTAL)).toBe(0)
  })

  test('noneFallsBackToDefault', () => {
    // SLICE_TYPE.NONE hides the spatial view (no slice dim applies); the helper
    // must return its safe default (2) rather than throw or yield NaN.
    expect(sliceTypeDim(SLICE_TYPE.NONE)).toBe(2)
  })

  test('sliceTypeNoneIsDistinct', () => {
    const values = Object.values(SLICE_TYPE)
    expect(SLICE_TYPE.NONE).toBe(5)
    expect(new Set(values).size).toBe(values.length) // all enum values unique
  })
})

describe('invGamma', () => {
  test('neutralGammaIsExactlyOne', () => {
    // The shaders skip the pow() on an exact 1.0, so the default must land
    // there bit-for-bit rather than at 0.9999.
    expect(invGamma(1)).toBe(1)
  })

  test('aboveOneBrightens', () => {
    // pow(rgb, e) with e < 1 moves a value in [0,1] toward 1.
    const e = invGamma(2)
    expect(e).toBeCloseTo(0.5, 10)
    expect(0.25 ** e).toBeGreaterThan(0.25)
  })

  test('belowOneDarkens', () => {
    const e = invGamma(0.5)
    expect(e).toBeCloseTo(2, 10)
    expect(0.25 ** e).toBeLessThan(0.25)
  })

  test('clampsToRange', () => {
    expect(invGamma(0)).toBe(1 / GAMMA_RANGE[0])
    expect(invGamma(-5)).toBe(1 / GAMMA_RANGE[0])
    expect(invGamma(1e6)).toBe(1 / GAMMA_RANGE[1])
  })

  test('nonFiniteIsNeutral', () => {
    // A NaN exponent would blank every sample, so it must fall back to the
    // no-op rather than reach the shader.
    expect(invGamma(Number.NaN)).toBe(1)
    expect(invGamma(Number.POSITIVE_INFINITY)).toBe(1)
  })
})

describe('lodGammaExponent', () => {
  const beta = 0.08

  test('is an exact no-op at the finest level', () => {
    expect(lodGammaExponent(1, beta)).toBe(1)
    // Below 1 is not a coarser level; treat it as no compensation.
    expect(lodGammaExponent(0.5, beta)).toBe(1)
  })

  test('a zero coefficient disables it at every level', () => {
    expect(lodGammaExponent(2, 0)).toBe(1)
    expect(lodGammaExponent(8, 0)).toBe(1)
  })

  test('brightens more as the brick gets coarser', () => {
    // Exponent < 1 raises a [0,1] colour, so a coarser brick is lifted further.
    const a = lodGammaExponent(2, beta)
    const b = lodGammaExponent(4, beta)
    const c = lodGammaExponent(8, beta)
    expect(a).toBeLessThan(1)
    expect(b).toBeLessThan(a)
    expect(c).toBeLessThan(b)
  })

  test('follows 1 - coefficient * log2(downsample)', () => {
    expect(lodGammaExponent(2, beta)).toBeCloseTo(1 - beta, 10)
    expect(lodGammaExponent(4, beta)).toBeCloseTo(1 - 2 * beta, 10)
    expect(lodGammaExponent(64, beta)).toBeCloseTo(1 - 6 * beta, 10)
  })

  test('clamps the coefficient to the accepted range', () => {
    // Half a pyramid level, picked so the 0.25 floor does not also bite: this
    // measures the coefficient clamp alone.
    const capped = lodGammaExponent(Math.SQRT2, 10)
    expect(capped).toBeCloseTo(
      lodGammaExponent(Math.SQRT2, LOD_BRIGHTNESS_RANGE[1]),
      10,
    )
    expect(capped).toBeCloseTo(1 - 0.5 * LOD_BRIGHTNESS_RANGE[1], 10)
  })

  test('floors the exponent so a deep pyramid cannot blow out', () => {
    expect(lodGammaExponent(1e6, LOD_BRIGHTNESS_RANGE[1])).toBe(0.25)
  })

  test('the default coefficient stays clear of the floor on a deep pyramid', () => {
    // The regression this shape replaced: growing the correction with
    // `downsample - 1` drove a seven-level pyramid (and the coarse floor built
    // from its coarsest level) straight into the 0.25 clamp at the default,
    // which read as a LOD boundary whose COARSE side was too bright. One step
    // per level has to leave headroom at the bottom of a real pyramid.
    const deepest = lodGammaExponent(
      64,
      VOLUME_DEFAULTS.lodBrightnessCompensation,
    )
    expect(deepest).toBeGreaterThan(0.4)
    expect(deepest).toBeLessThan(1)
  })

  test('non-finite inputs are a no-op rather than reaching the shader', () => {
    expect(lodGammaExponent(Number.NaN, beta)).toBe(1)
    expect(lodGammaExponent(Number.POSITIVE_INFINITY, beta)).toBe(1)
    expect(lodGammaExponent(4, Number.NaN)).toBe(1)
  })
})

describe('lodOpacityScale', () => {
  const c = 0.1

  test('defaults to a strict no-op', () => {
    // The default coefficient is 0: measured, this correction costs more in
    // accumulated colour than it recovers in alpha on dense structure.
    expect(lodOpacityScale(8, 0)).toBe(1)
    expect(lodOpacityScale(2, 0)).toBe(1)
  })

  test('is an exact no-op at the finest level', () => {
    expect(lodOpacityScale(1, c)).toBe(1)
    expect(lodOpacityScale(0.5, c)).toBe(1)
  })

  test('follows 1 + coefficient * (downsample - 1)', () => {
    expect(lodOpacityScale(2, c)).toBeCloseTo(1 + c, 10)
    expect(lodOpacityScale(4, c)).toBeCloseTo(1 + 3 * c, 10)
  })

  test('makes a coarser brick more opaque, never less', () => {
    const a = lodOpacityScale(2, c)
    const b = lodOpacityScale(4, c)
    expect(a).toBeGreaterThan(1)
    expect(b).toBeGreaterThan(a)
  })

  test('clamps the coefficient to the accepted range', () => {
    expect(lodOpacityScale(2, 10)).toBeCloseTo(1 + LOD_OPACITY_RANGE[1], 10)
  })

  test('caps the scale so a deep pyramid cannot go fully opaque', () => {
    expect(lodOpacityScale(1e6, LOD_OPACITY_RANGE[1])).toBe(8)
  })

  test('non-finite inputs are a no-op rather than reaching the shader', () => {
    expect(lodOpacityScale(Number.NaN, c)).toBe(1)
    expect(lodOpacityScale(Number.POSITIVE_INFINITY, c)).toBe(1)
    expect(lodOpacityScale(4, Number.NaN)).toBe(1)
  })
})

describe('nextSliceType', () => {
  test('cycles axial, coronal, sagittal, multiplanar, render, axial', () => {
    const { AXIAL, CORONAL, SAGITTAL, MULTIPLANAR, RENDER, NONE } = SLICE_TYPE
    expect(
      [AXIAL, CORONAL, SAGITTAL, MULTIPLANAR, RENDER].map(nextSliceType),
    ).toEqual([CORONAL, SAGITTAL, MULTIPLANAR, RENDER, AXIAL])
    expect(nextSliceType(NONE)).toBe(AXIAL)
  })
})

describe('normalizeVolumeRenderMode', () => {
  test('keeps each enum member', () => {
    for (const mode of [
      VOLUME_RENDER_MODE.COMPOSITE,
      VOLUME_RENDER_MODE.MAXIMUM,
      VOLUME_RENDER_MODE.SLICES,
      VOLUME_RENDER_MODE.CINEMATIC,
    ]) {
      expect(normalizeVolumeRenderMode(mode)).toBe(mode)
    }
  })

  // The shaders test the float uniform within 0.5 of a member, so a fractional
  // value must land on the member they would read, never stay in between
  // where the CPU's exact tests disagree with them.
  test('rounds a fractional value to the mode the shaders would read', () => {
    expect(normalizeVolumeRenderMode(2.25)).toBe(VOLUME_RENDER_MODE.SLICES)
    expect(normalizeVolumeRenderMode(1.4)).toBe(VOLUME_RENDER_MODE.MAXIMUM)
    expect(normalizeVolumeRenderMode(0.3)).toBe(VOLUME_RENDER_MODE.COMPOSITE)
    expect(normalizeVolumeRenderMode(2.6)).toBe(VOLUME_RENDER_MODE.CINEMATIC)
  })

  test('falls back to COMPOSITE for non-finite and out-of-range values', () => {
    for (const v of [
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      -1,
      4,
      3.6,
      42,
    ]) {
      expect(normalizeVolumeRenderMode(v)).toBe(VOLUME_RENDER_MODE.COMPOSITE)
    }
  })
})

describe('clampCrosscutWidth', () => {
  test('keeps a valid width', () => {
    expect(clampCrosscutWidth(2.5)).toBe(2.5)
    expect(clampCrosscutWidth(0)).toBe(0)
  })
  test('raises a negative width to 0', () => {
    expect(clampCrosscutWidth(-3)).toBe(0)
  })
  test('maps non-finite to the default', () => {
    expect(clampCrosscutWidth(Number.NaN)).toBe(4)
    expect(clampCrosscutWidth(Number.POSITIVE_INFINITY)).toBe(4)
  })
})

describe('clampSampleRate', () => {
  test('clamps to [1, 4] and maps non-finite to the default', () => {
    expect(clampSampleRate(2.5)).toBe(2.5)
    expect(clampSampleRate(0)).toBe(1)
    expect(clampSampleRate(-3)).toBe(1)
    expect(clampSampleRate(1e9)).toBe(4)
    expect(clampSampleRate(Number.NaN)).toBe(2)
    expect(clampSampleRate(Number.POSITIVE_INFINITY)).toBe(2)
  })
})

describe('clampFinite', () => {
  test('clamps to the range and maps non-finite to the fallback', () => {
    expect(clampFinite(0.5, [0, 1], 0.25)).toBe(0.5)
    expect(clampFinite(-3, [0, 1], 0.25)).toBe(0)
    expect(clampFinite(1e9, [0, 1], 0.25)).toBe(1)
    expect(clampFinite(Number.NaN, [0, 1], 0.25)).toBe(0.25)
    expect(clampFinite(Number.NEGATIVE_INFINITY, [0, 1], 0.25)).toBe(0.25)
  })
})

describe('clampCinematicOptions', () => {
  test('replacesBadValuesAndBoundsTheStep', () => {
    const o = clampCinematicOptions({
      stepVoxels: 0,
      maxFrames: Number.NaN,
      exposure: -1,
      lightElevation: -30,
      labelMode: 'bogus' as 'none',
    })
    expect(o.stepVoxels).toBe(0.05)
    expect(o.maxFrames).toBe(VOLUME_DEFAULTS.cinematic.maxFrames)
    expect(o.exposure).toBe(0)
    expect(o.lightElevation).toBe(-30)
    expect(o.labelMode).toBe(VOLUME_DEFAULTS.cinematic.labelMode)
    // Only a real boolean turns stochastic or deferred lighting on.
    expect(
      clampCinematicOptions({ isStochasticLighting: true })
        .isStochasticLighting,
    ).toBe(true)
    expect(
      clampCinematicOptions({
        isStochasticLighting: 'true' as unknown as boolean,
      }).isStochasticLighting,
    ).toBe(false)
    expect(
      clampCinematicOptions({ isDeferredLighting: true }).isDeferredLighting,
    ).toBe(true)
    expect(
      clampCinematicOptions({
        isDeferredLighting: 'true' as unknown as boolean,
      }).isDeferredLighting,
    ).toBe(false)
  })
})

describe('normalizeRotation2D', () => {
  test('rounds to the nearest quarter turn, as 0, 90, 180 or 270', () => {
    expect(
      [0, 90, 180, 270, 360, 450, -90, -180, -630, 45, 44, -44].map(
        normalizeRotation2D,
      ),
    ).toEqual([0, 90, 180, 270, 0, 90, 270, 180, 90, 90, 0, 0])
  })

  test('huge finite values still give a quarter turn; non-numbers give 0', () => {
    expect([0, 90, 180, 270]).toContain(normalizeRotation2D(2 ** 60))
    for (const v of [Number.NaN, Number.POSITIVE_INFINITY, -Infinity, 'x'])
      expect(normalizeRotation2D(v)).toBe(0)
  })
})
