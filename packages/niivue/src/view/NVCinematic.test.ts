import { describe, expect, test } from 'bun:test'
import { mat4, quat } from 'gl-matrix'
import { addColormap } from '@/cmap/NVCmaps'
import { NiiDataType, NiiIntentCode, VOLUME_DEFAULTS } from '@/NVConstants'
import type { ColorMap, NVImage } from '@/NVTypes'
import {
  bakeTransferFunction,
  CinematicCpuCache,
  CinematicFrameTimer,
  calibrationMap,
  canUseCinematicOverlays,
  cinematicDrawing,
  cinematicGeometry,
  cinematicOptionsForFrame,
  clipParams,
  clipTint,
  dilateLabels,
  findLabelVolume,
  HIDDEN_LABEL,
  halfFloatBits,
  halfFloatScale,
  hasScalarIntensity,
  labelMaterials,
  lightVector,
  packMarchParams,
  resampleLabelIds,
  sanitizeIntensities,
  TF_H,
  TF_W,
  tileKey,
  tileMarchParams,
} from './NVCinematic'

const ramp: ColorMap = {
  R: [0, 255],
  G: [0, 255],
  B: [0, 255],
  A: [0, 100],
  I: [0, 255],
}

describe('bakeTransferFunction', () => {
  test('plainColormapIgnoresGradient', () => {
    const tf = bakeTransferFunction(ramp, -1000, 1000)
    const alphaAt = (x: number, y: number) => tf.color[(y * TF_W + x) * 4 + 3]
    expect(alphaAt(255, 0)).toBe(100)
    expect(alphaAt(255, TF_H - 1)).toBe(100)
    expect(tf.maxAlpha[255]).toBe(100)
    expect([tf.huMin, tf.huMax, tf.gMax, tf.shininess]).toEqual([
      -1000, 1000, 1000, 40,
    ])
  })

  test('edgeAlphaAppliesAtHighGradient', () => {
    const tf = bakeTransferFunction(
      { ...ramp, E: [0, 250], S: [0, 200], labelBlend: 0.5 },
      0,
      1,
    )
    const o = ((TF_H - 1) * TF_W + 255) * 4
    expect(tf.color[o + 3]).toBe(250)
    // Surfaceness 1 and full specular on the top row, none on the first.
    expect(tf.material[((TF_H - 1) * TF_W + 255) * 2 + 1]).toBe(255)
    expect(tf.material[255 * 2]).toBe(0)
    expect(tf.maxAlpha[255]).toBe(250)
    expect(tf.labelBlend).toBe(0.5)
  })

  test('maxAlphaPrefixTracksBandPassOccupancy', () => {
    const tf = bakeTransferFunction(
      {
        R: [0, 255, 255, 0],
        G: [0, 255, 255, 0],
        B: [0, 255, 255, 0],
        A: [0, 0, 255, 0],
        I: [0, 63, 128, 193],
      },
      0,
      255,
    )
    expect(tf.maxAlphaPrefix[63]).toBe(0)
    expect(tf.maxAlphaPrefix[128]).toBeGreaterThan(0)
    expect(tf.maxAlphaPrefix[255]).toBe(tf.maxAlphaPrefix[192])
    expect(tf.maxAlphaPrefix[255] - tf.maxAlphaPrefix[0]).toBeGreaterThan(0)
  })
})

describe('labelMaterials', () => {
  const table: ColorMap = {
    R: [0, 255, 10],
    G: [0, 0, 20],
    B: [0, 0, 30],
    A: [0, 255, 128],
    I: [0, 3, 7],
    S: [0, 255, 0],
    lo: [0, 30, 0],
    hi: [0, 70, 0],
    surface: [0, 255, 0],
  }

  test('indexesByLabelValue', () => {
    const { materials, isVisible } = labelMaterials(table)
    expect(Array.from(materials.subarray(3 * 8, 3 * 8 + 8))).toEqual([
      1, 0, 0, 1, 30, 70, 1, 1,
    ])
    expect(isVisible[3]).toBe(1)
    expect(isVisible[7]).toBe(1)
    expect(isVisible[0]).toBe(0)
  })

  test('hiddenLabelsGetZeroOpacity', () => {
    const { materials, isVisible } = labelMaterials(table, [7])
    expect(materials[7 * 8 + 3]).toBe(0)
    expect(isVisible[7]).toBe(0)
  })

  test('selectedLabelsDimTheOthers', () => {
    const { materials } = labelMaterials(table, [], 1, [3])
    expect(materials[3 * 8 + 3]).toBe(1)
    expect(materials[7 * 8 + 3]).toBeCloseTo((0.25 * 128) / 255)
  })

  test('plainLabelTableIsLabelShaped', () => {
    const { materials } = labelMaterials({
      ...table,
      lo: undefined,
      hi: undefined,
    })
    expect(materials[3 * 8 + 4]).toBeLessThan(materials[3 * 8 + 5])
    expect(materials[3 * 8 + 5]).toBeLessThan(-1000)
  })
})

describe('dilateLabels', () => {
  test('visibleLabelSpreadsOneVoxelAndHiddenBecomes255', () => {
    // 5 x 1 x 1: [0, 2, 1, 0, 0] with label 1 visible, 2 hidden.
    const isVisible = new Uint8Array(256)
    isVisible[1] = 1
    const { ids: out } = dilateLabels(
      Uint8Array.from([0, 2, 1, 0, 0]),
      [5, 1, 1],
      isVisible,
    )
    expect(Array.from(out)).toEqual([0, 1, 1, 1, 0])
    const { ids: alone } = dilateLabels(
      Uint8Array.from([2, 0]),
      [2, 1, 1],
      isVisible,
    )
    expect(Array.from(alone)).toEqual([HIDDEN_LABEL, 0])
    // Sparse 3D labels, against a lookup by coordinates.
    const [nx, ny, nz] = [7, 6, 5]
    const src = Uint8Array.from({ length: nx * ny * nz }, (_, i) =>
      i % 11 === 0 ? 1 : i % 13 === 0 ? 2 : 0,
    )
    const at = (x: number, y: number, z: number) =>
      x < 0 || y < 0 || z < 0 || x >= nx || y >= ny || z >= nz
        ? 0
        : src[x + nx * (y + ny * z)]
    const expected = Array.from(src, (l, i) => {
      const [x, y, z] = [
        i % nx,
        Math.floor(i / nx) % ny,
        Math.floor(i / nx / ny),
      ]
      const near = [-1, 0, 1].flatMap((d) => [
        at(x + d, y, z),
        at(x, y + d, z),
        at(x, y, z + d),
      ])
      return near.includes(1) ? 1 : l && HIDDEN_LABEL
    })
    expect(Array.from(dilateLabels(src, [nx, ny, nz], isVisible).ids)).toEqual(
      expected,
    )
    // Last byte of a 32-byte block, and the word after it, in isolated rows.
    const two = new Uint8Array(36 * 2 * 7)
    two[103] = two[359] = 1
    const { ids, zRange } = dilateLabels(two, [36, 2, 7], isVisible)
    expect(Array.from(ids).flatMap((v, i) => (v ? [i] : []))).toEqual([
      31, 102, 103, 104, 139, 175, 287, 323, 358, 359, 431,
    ])
    expect(zRange).toEqual([0, 5])
  })
})

describe('calibrationMap', () => {
  test('mapsLabelMediansPiecewiseLinearly', () => {
    const img = new Float32Array(70)
    const ids = new Uint8Array(70)
    for (let i = 0; i < 70; i++) {
      ids[i] = (i % 2) + 1
      img[i] = ids[i] === 1 ? 300 : 500
    }
    const map = calibrationMap(img, ids, [
      [[1], 100],
      [[2], 200],
    ])
    expect(map?.(300)).toBe(100)
    expect(map?.(500)).toBe(200)
    expect(map?.(700)).toBe(300)
  })

  test('needsTwoLabelledTissues', () => {
    const ids = new Uint8Array(14).fill(1)
    expect(calibrationMap(new Float32Array(14), ids, [[[1], 0]])).toBeNull()
  })
})

describe('clipParams', () => {
  test('rescalesPlanesToMillimetres', () => {
    // 100 mm cube: frac p maps to 100 * p mm.
    const frac2mm = mat4.fromScaling(mat4.create(), [100, 100, 100])
    const { mm2frac } = cinematicGeometry(frac2mm, [10, 10, 10])
    const off = [0, 0, 0, 2]
    const out = clipParams([1, 0, 0, 0.1, ...off], true, mm2frac)
    expect(Array.from(out.subarray(48, 50))).toEqual([1, 1])
    // Plane at x_frac 0.6 (60 mm): dot(n', p) - d' is mm from it, p in frac.
    const [nx, , , d] = out
    expect(nx * 0.6 - d).toBeCloseTo(0, 4)
    expect(nx * 0.7 - d).toBeCloseTo(10, 4)
  })

  test('skipsInactivePlanes', () => {
    const out = clipParams([0, 0, 1, 2], false, mat4.create())
    expect(out[48]).toBe(0)
  })
})

describe('geometry, light and uniforms', () => {
  test('gradientConversionAndVoxelSize', () => {
    const frac2mm = mat4.fromScaling(mat4.create(), [20, 30, 40])
    const geo = cinematicGeometry(frac2mm, [10, 10, 10])
    expect(geo.voxelMM).toBe(2)
    // dI/dvoxel -> dI/dmm: divide by the voxel size along that axis.
    expect(geo.gradToMM[0]).toBeCloseTo(0.5)
    expect(geo.gradToMM[5]).toBeCloseTo(1 / 3)
  })

  test('lightFollowsTheCamera', () => {
    const [x, y, z] = lightVector(mat4.create(), 0, 0)
    expect([x, y, z]).toEqual([0, 0, 1])
    expect(lightVector(mat4.create(), 90, 0)[1]).toBeCloseTo(1)
  })

  test('packsTheParamsLayout', () => {
    const geo = cinematicGeometry(mat4.create(), [4, 4, 4])
    const args = {
      geometry: geo,
      invMVP: mat4.create(),
      model: mat4.create(),
      width: 64,
      height: 32,
      frame: 5,
      options: VOLUME_DEFAULTS.cinematic,
      tf: bakeTransferFunction(ramp, -1, 1),
      clip: new Float32Array(52),
      labelInfo: [1, 0, 0.5, 0],
      overlayInfo: [1, 0, 1, 1],
    }
    const out = packMarchParams(args)
    expect(out.length).toBe(144)
    expect(Array.from(out.subarray(48, 50))).toEqual([64, 32])
    expect(out[61]).toBe(5)
    expect(Array.from(out.subarray(124, 128))).toEqual([1, 0, 0.5, 0])
    expect(Array.from(out.subarray(128, 132))).toEqual([1, 0, 1, 1])
    expect(out[132]).toBe(0) // stochastic lighting off by default
    const on = packMarchParams({
      ...args,
      options: { ...VOLUME_DEFAULTS.cinematic, isStochasticLighting: true },
    })
    expect(on[132]).toBe(1)
    const deferred = packMarchParams({
      ...args,
      options: {
        ...VOLUME_DEFAULTS.cinematic,
        isStochasticLighting: true,
        isDeferredLighting: true,
      },
    })
    expect(deferred[132]).toBe(2)
  })

  test('tileInputsDriveKeyAndParams', () => {
    const t = {
      index: 0,
      rect: [0, 0, 64.4, 32],
      mvp: mat4.create(),
      model: mat4.create(),
      clipPlanes: new Float32Array(24),
      clipPlaneColor: [0.7, 0, 0.7, -0.2],
      isClipCutaway: false,
      clipPlaneOverlay: true,
      isBackgroundVisible: false,
      gamma: 1,
      isOverlayOpacityCorrected: true,
      paqdUniforms: [0.25, 0.5, 0.5, 1],
      background: [0, 0, 0, 1],
    }
    expect(tileKey('k', t)).not.toBe(tileKey('k', { ...t, gamma: 2 }))
    expect(tileKey('k', t)).not.toBe(
      tileKey('k', { ...t, clipPlaneColor: [0.7, 0, 0.7, 0] }),
    )
    expect(tileKey('k', t)).not.toBe(
      tileKey('k', { ...t, paqdUniforms: [0, 0.5, 0.5, 1] }),
    )
    const out = tileMarchParams(
      t,
      3,
      cinematicGeometry(mat4.create(), [4, 4, 4]),
      bakeTransferFunction(ramp, -1, 1),
      VOLUME_DEFAULTS.cinematic,
      [1, 0, 0.5, 9],
      false,
      true,
    )
    expect(Array.from(out.subarray(48, 50))).toEqual([64, 32])
    expect(out[61]).toBe(3)
    // Background visibility replaces labelInfo.w.
    expect(Array.from(out.subarray(124, 128))).toEqual([1, 0, 0.5, 0])
    expect(Array.from(out.subarray(128, 132))).toEqual([0, 1, 1, 1])
    // A negative clip alpha tints the cut face by its magnitude.
    expect(Array.from(out.subarray(136, 140))).toEqual([
      Math.fround(0.7),
      0,
      Math.fround(0.7),
      Math.fround(0.2),
    ])
    expect(Array.from(out.subarray(140, 144))).toEqual([0.25, 0.5, 0.5, 1])
  })

  test('clipTintOnlyForNegativeAlpha', () => {
    expect(clipTint([1, 0.5, 0, -0.3])).toEqual([1, 0.5, 0, 0.3])
    // Translucent (positive) and transparent (zero) draw no tint.
    expect(clipTint([1, 0.5, 0, 0.4])[3]).toBe(0)
    expect(clipTint([1, 0.5, 0, 0])[3]).toBe(0)
  })
})

/** A RAS-ordered float volume on an n^3 unit grid. */
function volume(img: Float32Array, n: number, extra: Partial<NVImage> = {}) {
  return {
    img,
    dimsRAS: [3, n, n, n],
    img2RASstep: [1, n, n * n],
    img2RASstart: [0, 0, 0],
    frac2mm: mat4.fromScaling(mat4.create(), [n, n, n]),
    hdr: { scl_slope: 1, scl_inter: 0 },
    calMin: 0,
    calMax: 100,
    colormap: 'gray',
    opacity: 1,
    ...extra,
  } as unknown as NVImage
}

describe('findLabelVolume', () => {
  test('picksADrawnLabelVolumeOnTheSameGrid', () => {
    const base = volume(new Float32Array(8), 2)
    const lut = { lut: new Uint8ClampedArray(4) }
    const hidden = volume(new Float32Array(8), 2, {
      colormapLabel: lut,
      opacity: 0,
    })
    const other = volume(new Float32Array(27), 3, { colormapLabel: lut })
    const labels = volume(new Float32Array(8), 2, { colormapLabel: lut })
    // The same grid wins; another grid is used (resampled) only without one.
    expect(findLabelVolume([base, hidden, other, labels])).toBe(labels)
    expect(findLabelVolume([base, other])).toBe(other)
    // One voxel is far apart for 10 nm voxels too.
    const nm = (x: number) =>
      volume(new Float32Array(8), 2, {
        colormapLabel: lut,
        pixDimsRAS: [1, 1e-5, 1e-5, 1e-5],
        frac2mm: mat4.fromRotationTranslationScale(
          mat4.create(),
          quat.create(),
          [x, 0, 0],
          [2e-5, 2e-5, 2e-5],
        ),
      })
    const aligned = nm(0)
    expect(findLabelVolume([nm(0), nm(1e-5), aligned])).toBe(aligned)
    // PAQD holds label/probability pairs, not label ids.
    const paqd = volume(new Float32Array(8), 2, {
      colormapLabel: lut,
      hdr: {
        intent_code: NiiIntentCode.NIFTI_INTENT_LABEL,
        datatypeCode: NiiDataType.DT_RGBA32,
      } as NVImage['hdr'],
    })
    expect(findLabelVolume([base, paqd])).toBeNull()
  })
})

test('resampleLabelIdsPlacesASliceSubsetOnTheBaseGrid', () => {
  // frac2mm as calculateRAS builds it for an axis-aligned 1 mm grid: voxel i centre at origin + i.
  const frac2mm = (d: number[], o: number[]) => {
    const m = mat4.fromScaling(mat4.create(), d as [number, number, number])
    m[12] = o[0] - 0.5
    m[13] = o[1] - 0.5
    m[14] = o[2] - 0.5
    return m
  }
  // A 2x2x2 SEG covering slices 1-2 of a 2x2x4 image (IDC SEGs keep only segmented slices).
  const seg = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])
  const out = resampleLabelIds(
    seg,
    [2, 2, 2],
    frac2mm([2, 2, 2], [0, 0, 1]),
    [2, 2, 4],
    frac2mm([2, 2, 4], [0, 0, 0]),
  )
  expect(Array.from(out)).toEqual([
    0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 0, 0, 0, 0,
  ])
})

test('standardOverlaysExcludeVisibleLabelsAndStreamedVolumes', () => {
  const base = volume(new Float32Array(8), 2)
  const stats = volume(new Float32Array(27), 3)
  const labels = volume(new Float32Array(8), 2, {
    colormapLabel: { lut: new Uint8ClampedArray(4) },
  })
  expect(canUseCinematicOverlays([base, stats])).toBe(true)
  expect(canUseCinematicOverlays([base, stats, labels])).toBe(false)
  labels.visible = false
  expect(canUseCinematicOverlays([base, stats, labels])).toBe(true)
  expect(
    canUseCinematicOverlays([base, { ...stats, chunkSource: {} } as NVImage]),
  ).toBe(false)
})

describe('CinematicCpuCache', () => {
  const n = 4
  addColormap('cinematicTestLabels', {
    R: [0, 255],
    G: [0, 0],
    B: [0, 0],
    labels: ['', 'one'],
  })
  const base = volume(new Float32Array(n ** 3).fill(50), n)
  const ids = new Float32Array(n ** 3)
  ids[0] = 1
  const labels = volume(ids, n, {
    colormap: 'cinematicTestLabels',
    colormapLabel: { lut: new Uint8ClampedArray(8) },
  })

  test('rebuildsOnlyWhatChanged', () => {
    const cache = new CinematicCpuCache()
    const opts = { ...VOLUME_DEFAULTS.cinematic }
    const first = cache.update(base, labels, opts)
    expect(first?.intensity?.values.length).toBe(n ** 3)
    expect(first?.tf?.huMax).toBe(100)
    expect(first?.labels?.info[0]).toBe(1)
    expect(first?.labels?.ids?.[1]).toBe(1) // dilated
    const same = cache.update(base, labels, opts)
    expect(same?.intensity).toBeNull()
    expect(same?.tf).toBeNull()
    expect(same?.labels).toBeNull()
    expect(same?.version).toBe(first?.version)

    labels.hiddenLabels = [1]
    const hidden = cache.update(base, labels, opts)
    expect(hidden?.intensity).toBeNull()
    expect(hidden?.labels?.ids?.[0]).toBe(HIDDEN_LABEL)
    expect(hidden?.version).toBeGreaterThan(first?.version ?? 0)

    base.calMax = 200
    expect(cache.update(base, labels, opts)?.tf?.huMax).toBe(200)

    const none = cache.update(base, labels, { ...opts, labelMode: 'none' })
    expect(none?.labels?.ids).toBeNull()
    expect(none?.labels?.info[0]).toBe(0)

    // A streamed volume's floor is drawn at the volume's placement.
    const frac2mm = mat4.fromScaling(mat4.create(), [8 * n, 8 * n, 8 * n])
    const placed = cache.update(base, labels, { ...opts, frac2mm })
    expect(placed?.intensity).toBeNull()
    expect(placed?.geometry?.voxelMM).toBe(8)
  })

  test('itsOwnColormapKeepsItsWindow', () => {
    addColormap('cinematicTestTf', {
      R: [0, 255],
      G: [0, 255],
      B: [0, 255],
      min: -1000,
      max: 1500,
    })
    const vol = volume(new Float32Array(n ** 3).fill(50), n)
    const cache = new CinematicCpuCache()
    const opts = { ...VOLUME_DEFAULTS.cinematic, colormap: 'cinematicTestTf' }
    const tf = cache.update(vol, null, opts)?.tf
    expect([tf?.huMin, tf?.huMax]).toEqual([-1000, 1500])
    // A 2D window drag (or a linked pane's) must not restart the render.
    vol.calMax = 200
    expect(cache.update(vol, null, opts)?.tf).toBeNull()
    opts.colormap = 'unregistered'
    expect(cache.update(vol, null, opts)?.tf?.huMax).toBe(200)
  })

  test('rejectsLabelValuesAbove254', () => {
    const big = new Float32Array(n ** 3)
    big[0] = 300
    const bad = volume(big, n, {
      colormap: 'cinematicTestLabels',
      colormapLabel: { lut: new Uint8ClampedArray(8) },
    })
    const cache = new CinematicCpuCache()
    const out = cache.update(base, bad, { ...VOLUME_DEFAULTS.cinematic })
    expect(out?.labels?.ids).toBeNull()
    expect(cache.labelProblem).not.toBe('')
    // A label-key change reuses the cached scan but keeps its problem.
    bad.hiddenLabels = [1]
    cache.update(base, bad, { ...VOLUME_DEFAULTS.cinematic })
    expect(cache.labelProblem).not.toBe('')
    cache.update(base, bad, { ...VOLUME_DEFAULTS.cinematic, labelMode: 'none' })
    expect(cache.labelProblem).toBe('')
  })
})

describe('drawing labels', () => {
  addColormap('cinematicTestDrawing', {
    R: [0, 255, 0],
    G: [0, 0, 255],
    B: [0, 0, 0],
    A: [0, 255, 0],
    I: [0, 1, 2],
    labels: ['', 'shown', 'hidden'],
    // Ignored: a drawing never calibrates the intensities.
    normalize: [
      [[0], 0],
      [[1], 100],
    ],
  })
  // Raw axes permuted and unequal: reading the bitmap through img2RAS* would
  // move its voxels.
  const layout = {
    dimsRAS: [3, 4, 3, 2],
    img2RASstep: [6, 1, 3],
    img2RASstart: [0, 0, 0],
  }
  const base = volume(new Float32Array(24).fill(50), 4, layout)
  const opts = VOLUME_DEFAULTS.cinematic
  const drawingOf = (voxels: Record<number, number>) => {
    const img = new Uint8Array(24)
    for (const [i, v] of Object.entries(voxels)) img[Number(i)] = v
    return {
      vol: { ...volume(new Float32Array(0), 4, layout), img } as NVImage,
      colormap: 'cinematicTestDrawing',
      isHeld: false,
    }
  }

  test('bitmapIsAlreadyInRASOrder', () => {
    // Voxel (3, 0, 0) and its x, y and z neighbours.
    const out = new CinematicCpuCache().update(
      base,
      null,
      opts,
      drawingOf({ 3: 1 }),
    )
    const lit = Array.from(out?.labels?.ids ?? []).flatMap((v, i) =>
      v ? [i] : [],
    )
    expect(lit).toEqual([2, 3, 7, 15])
  })

  test('hiddenLabelsAreCutOutButUnknownIdsAnd255AreNot', () => {
    const cache = new CinematicCpuCache()
    const drawing = drawingOf({ 0: 1, 9: 2, 11: 9, 23: 255 })
    const ids = cache.update(base, null, opts, drawing)?.labels?.ids
    expect([0, 9, 11, 23].map((i) => ids?.[i])).toEqual([1, HIDDEN_LABEL, 0, 0])
    expect(drawing.vol.img?.[11]).toBe(9)
    expect(cache.labelProblem).toContain('255')
  })

  test('nothingVisibleLeavesTheAnatomy', () => {
    const only = { ...opts, labelMode: 'only' as const }
    const cache = new CinematicCpuCache()
    // An empty drawing is no problem; hidden labels alone are reported.
    expect(cache.update(base, null, only, drawingOf({}))?.labels?.info[0]).toBe(
      0,
    )
    expect(cache.labelProblem).toBe('')
    const hidden = drawingOf({ 5: 2 })
    expect(cache.update(base, null, only, hidden)?.labels?.info[0]).toBe(0)
    expect(cache.labelProblem).not.toBe('')
    // Other modes still cut hidden labels out of the anatomy.
    const out = new CinematicCpuCache().update(base, null, opts, hidden)
    expect(out?.labels?.ids?.[5]).toBe(HIDDEN_LABEL)
  })

  test('anEditRebuildsOnlyTheLabelsOnceTheDragEnds', () => {
    const cache = new CinematicCpuCache()
    const drawing = drawingOf({ 0: 1 })
    cache.update(base, null, opts, drawing)
    ;(drawing.vol.img as Uint8Array)[23] = 1
    drawing.vol._dataVersion = 1
    const held = { ...drawing, isHeld: true }
    expect(cache.update(base, null, opts, held)?.labels).toBeNull()
    const done = cache.update(base, null, opts, drawing)
    expect(done?.intensity).toBeNull()
    expect(done?.labels?.ids?.[23]).toBe(1)
    // Another drawing does not wait for the drag.
    const other = { ...drawingOf({ 12: 1 }), isHeld: true }
    expect(cache.update(base, null, opts, other)?.labels?.ids?.[12]).toBe(1)
    // Nor does a switch keep the held version of the drawing it replaced.
    ;(other.vol.img as Uint8Array)[15] = 1
    other.vol._dataVersion = 1
    const dropped = { ...other, isHeld: false }
    expect(cache.update(base, null, opts, dropped)?.labels?.ids?.[15]).toBe(1)
    // With labels off, an edit leaves the converged image alone.
    const off = { ...opts, labelMode: 'none' as const }
    cache.update(base, null, off, drawing)
    drawing.vol._dataVersion = 2
    expect(cache.update(base, null, off, drawing)?.labels).toBeNull()
  })

  test('overlaysComeFirstAndOpacityOnlySwitches', () => {
    const { vol } = drawingOf({ 0: 1 })
    const md = (opacity: number) =>
      ({
        drawingVolume: vol,
        draw: { opacity, colormap: 'draw' },
        _isDragging: false,
      }) as Parameters<typeof cinematicDrawing>[0]
    const stats = volume(new Float32Array(27), 3)
    expect(cinematicDrawing(md(1 / 255), [base])?.vol).toBe(vol)
    expect(cinematicDrawing(md(0), [base])).toBeNull()
    expect(cinematicDrawing(md(1), [base, stats])).toBeNull()
    stats.visible = false
    expect(cinematicDrawing(md(1), [base, stats])?.vol).toBe(vol)
    // A drawing left from another grid.
    expect(cinematicDrawing(md(1), [stats])).toBeNull()
  })
})

test('cinematicReadsTheDisplayed4DFrame', () => {
  const img = new Float32Array(16)
  img.fill(10, 0, 8)
  img.fill(30, 8)
  const vol = volume(img, 2, { nVox3D: 8, frame4D: 0 })
  const cache = new CinematicCpuCache()
  const opts = VOLUME_DEFAULTS.cinematic
  expect(cache.update(vol, null, opts)?.intensity?.values[0]).toBe(
    halfFloatBits(new Float32Array([10]))[0],
  )
  vol.frame4D = 1
  expect(cache.update(vol, null, opts)?.intensity?.values[0]).toBe(
    halfFloatBits(new Float32Array([30]))[0],
  )
})

describe('affine changes', () => {
  const opts = VOLUME_DEFAULTS.cinematic
  const moved = (vol: NVImage): mat4 =>
    mat4.translate(mat4.create(), vol.frac2mm as mat4, [1, 2, 3])

  test('geometryFollowsFrac2mmWithoutReuploadingIntensities', () => {
    const vol = volume(new Float32Array(8).fill(50), 2)
    const cache = new CinematicCpuCache()
    const first = cache.update(vol, null, opts)
    vol.frac2mm = moved(vol)
    const out = cache.update(vol, null, opts)
    expect(out?.intensity).toBeNull()
    expect(Array.from(out?.geometry?.mm2frac ?? [])).toEqual(
      Array.from(mat4.invert(mat4.create(), vol.frac2mm as mat4) as mat4),
    )
    // Accumulation restarts on the version.
    expect(out?.version).toBeGreaterThan(first?.version ?? 0)
    const again = cache.update(vol, null, opts)
    expect(again?.geometry).toBeNull()
    expect(again?.version).toBe(out?.version)
  })

  test('aReorderedVolumeReuploadsItsIntensities', () => {
    const img = new Float32Array(8)
    img[1] = 100
    const vol = volume(img, 2)
    const cache = new CinematicCpuCache()
    cache.update(vol, null, opts)
    // calculateRAS assigns new arrays; equal values are no new voxel order.
    vol.img2RASstep = [1, 2, 4]
    vol.frac2mm = moved(vol)
    expect(cache.update(vol, null, opts)?.intensity).toBeNull()
    vol.img2RASstep = [2, 1, 4]
    vol.frac2mm = moved(vol)
    const out = cache.update(vol, null, opts)
    expect(out?.intensity?.values[2]).toBe(
      halfFloatBits(new Float32Array([100]))[0],
    )
    expect(out?.intensity?.geometry.mm2frac).toEqual(
      mat4.invert(mat4.create(), vol.frac2mm as mat4) as mat4,
    )
  })
})

test('onlyScalarVolumesHaveAnIntensityToTrace', () => {
  const of = (datatypeCode: number) =>
    volume(new Float32Array(8), 2, {
      hdr: { datatypeCode } as NVImage['hdr'],
    })
  expect(hasScalarIntensity(of(NiiDataType.DT_RGB24))).toBe(false)
  expect(hasScalarIntensity(of(NiiDataType.DT_RGBA32))).toBe(false)
  expect(hasScalarIntensity(of(NiiDataType.DT_FLOAT32))).toBe(true)
  expect(hasScalarIntensity(of(NiiDataType.DT_UINT8))).toBe(true)
})

describe('half-float range', () => {
  const opts = VOLUME_DEFAULTS.cinematic
  const INF_BITS = 0x7c00
  const isFiniteHalf = (bits: number) => (bits & INF_BITS) !== INF_BITS

  test('sanitizeReplacesNaNWithBackgroundAndClampsInf', () => {
    const img = new Float32Array([
      Number.NaN,
      -50,
      70,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
    ])
    sanitizeIntensities(img)
    expect(Array.from(img)).toEqual([-50, -50, 70, 70, -50])
    // All above zero: a NaN must not become tissue.
    const positive = new Float32Array([Number.NaN, 100])
    sanitizeIntensities(positive)
    expect(Array.from(positive)).toEqual([0, 100])
    const empty = new Float32Array([Number.NaN, Number.POSITIVE_INFINITY])
    sanitizeIntensities(empty)
    expect(Array.from(empty)).toEqual([0, 0])
  })

  test('scaleIsAPowerOfTwoAndOnlyWhenNeeded', () => {
    expect(halfFloatScale(new Float32Array([0, 65504]))).toBe(1)
    expect(halfFloatScale(new Float32Array([0, 100000]))).toBe(0.5)
    expect(halfFloatScale(new Float32Array([-100000, 1]))).toBe(0.5)
    const s = halfFloatScale(new Float32Array([1e30]))
    expect(Number.isInteger(Math.log2(s))).toBe(true)
    expect(1e30 * s).toBeLessThanOrEqual(65504)
    expect(1e30 * s).toBeGreaterThan(65504 / 2)
  })

  test('outOfRangeDataUploadsFiniteAndCarriesTheScale', () => {
    const img = new Float32Array(8)
    img[7] = 100000
    const vol = volume(img, 2, { calMin: 20000, calMax: 100000 })
    const out = new CinematicCpuCache().update(vol, null, opts)
    expect(out?.intensity?.values.every(isFiniteHalf)).toBe(true)
    expect(out?.intensity?.values[7]).toBe(
      halfFloatBits(new Float32Array([50000]))[0],
    )
    expect(out?.tf?.huMin).toBe(10000)
    expect(out?.tf?.huMax).toBe(50000)
    expect(out?.tf?.gMax).toBe(500)
  })

  test('aLargeVolumeClassifiesAsTheSameDataAtASmallerScale', () => {
    addColormap('cinematicTestRamp', {
      ...ramp,
      gradient: { lo: 20, hi: 200 },
      gMax: 1000,
    })
    const of = (k: number) => {
      const img = new Float32Array(8).map((_, i) => i * 10 * k)
      const vol = volume(img, 2, {
        colormap: 'cinematicTestRamp',
        calMin: 10 * k,
        calMax: 60 * k,
      })
      return new CinematicCpuCache().update(vol, null, opts)
    }
    // k = 1024 needs a scale of 1/2. In uniforms and tables everything is the
    // k = 512 scene, whose gradient thresholds sit at the same place in data.
    const big = of(1024)
    const same = of(512)
    expect(big?.tf?.huMin).toBe(same?.tf?.huMin as number)
    expect(big?.tf?.huMax).toBe(same?.tf?.huMax as number)
    expect(Array.from(big?.tf?.color ?? [])).toEqual(
      Array.from(same?.tf?.color ?? []),
    )
    expect(big?.intensity?.values).toEqual(
      same?.intensity?.values as Uint16Array,
    )
    expect(big?.tf?.gMax).toBe((same?.tf?.gMax as number) / 2)
  })

  test('labelRampsFollowTheScaleButAlwaysOnStays', () => {
    const table = {
      R: [0, 255],
      G: [0, 255],
      B: [0, 255],
      A: [255, 255],
      I: [0, 1],
    }
    const scaled = labelMaterials(
      { ...table, lo: [0, 1000], hi: [0, 2000] },
      [],
      0.5,
    ).materials
    // Label 1's second texel starts at float 12.
    expect(Array.from(scaled.subarray(12, 14))).toEqual([500, 1000])
    const plain = labelMaterials(table, [], 0.5).materials
    expect(Array.from(plain.subarray(12, 14))).toEqual(
      Array.from(labelMaterials(table).materials.subarray(12, 14)),
    )
  })

  test('calibratedIntensitiesAreScaledAfterCalibration', () => {
    addColormap('cinematicTestCalib', {
      R: [0, 255],
      G: [0, 0],
      B: [0, 0],
      labels: ['', 'a', 'b'],
      normalize: [
        [[1], 0],
        [[2], 200000],
      ],
    })
    const img = new Float32Array(64).fill(10)
    const ids = new Float32Array(64).fill(1)
    for (let i = 0; i < 32; i++) {
      img[i] = 20
      ids[i] = 2
    }
    const vol = volume(img, 4, { calMin: 10, calMax: 20 })
    const labels = volume(ids, 4, {
      colormap: 'cinematicTestCalib',
      colormapLabel: { lut: new Uint8ClampedArray(12) },
    })
    const out = new CinematicCpuCache().update(vol, labels, opts)
    expect(out?.intensity?.values.every(isFiniteHalf)).toBe(true)
    // Calibrated window 0..200000, scaled by 1/4 to fit.
    expect(out?.tf?.huMax).toBe(50000)
  })

  test('nanVoxelsNeverReachTheTexture', () => {
    const img = new Float32Array(8).fill(Number.NaN)
    img[0] = 100
    const out = new CinematicCpuCache().update(volume(img, 2), null, opts)
    const zero = halfFloatBits(new Float32Array([0]))[0]
    expect(out?.intensity?.values[1]).toBe(zero)
    expect(out?.intensity?.values.every(isFiniteHalf)).toBe(true)
  })
})

describe('hidden background', () => {
  const opts = VOLUME_DEFAULTS.cinematic
  const labels = volume(new Float32Array(8), 2, {
    colormapLabel: { lut: new Uint8ClampedArray(4) },
  })
  const hidden = volume(new Float32Array(8), 2, { visible: false })
  const clear = volume(new Float32Array(8), 2, { opacity: 0 })
  const shown = volume(new Float32Array(8), 2)

  test('aVisibleLabelVolumeDrawsAloneOverAHiddenBackground', () => {
    expect(cinematicOptionsForFrame(hidden, labels, opts).labelMode).toBe(
      'only',
    )
    expect(cinematicOptionsForFrame(clear, labels, opts).labelMode).toBe('only')
  })

  test('otherwiseTheOptionsAreUntouched', () => {
    expect(cinematicOptionsForFrame(shown, labels, opts)).toBe(opts)
    expect(cinematicOptionsForFrame(hidden, null, opts)).toBe(opts)
    const none = { ...opts, labelMode: 'none' as const }
    expect(cinematicOptionsForFrame(hidden, labels, none)).toBe(none)
  })
})

test('frameTimerAveragesTheFirstFramesAfterARestart', () => {
  const timer = new CinematicFrameTimer()
  timer.restart()
  const stale = timer.generation - 1
  timer.add(100, stale) // measured before the restart: dropped
  for (let i = 0; i < 9; i++) timer.add(2, timer.generation)
  expect(timer.meanMs(true)).toBeNull()
  expect(timer.meanMs(false)).toBe(2) // converged early
  timer.add(12, timer.generation)
  timer.add(1000, timer.generation) // past the window
  expect(timer.meanMs(true)).toBe(3)
})
