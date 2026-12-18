import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { log } from '@/logger'
import { LABEL_LUT_WIDTH, labelLutTexels } from '@/view/NVOrient'
import {
  addColormap,
  colormapKey,
  colormapNames,
  customColormaps,
  drawingColormapNames,
  grownLabelLut,
  invertLut,
  isDrawingColormap,
  isGeneratedLabelColormap,
  isLabelColormap,
  labelLutFor,
  lookupColorMap,
  lutrgba8,
  makeLabelLut,
  makeLut,
  resolveDefaultWindow,
  restoreColormaps,
  shownLabelLut,
  snapshotColormaps,
  withColormapWindow,
} from './NVCmaps'

type LutJson = {
  R?: unknown
  G?: unknown
  B?: unknown
  A?: unknown
  I?: unknown
  labels?: unknown
  min?: unknown
  max?: unknown
}

const isNumberArray = (value: unknown): value is number[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'number')

const expectByteValues = (values: number[]) => {
  for (const value of values) {
    expect(Number.isInteger(value)).toBe(true)
    expect(value).toBeGreaterThanOrEqual(0)
    expect(value).toBeLessThanOrEqual(255)
  }
}

const lutDirectory = join(import.meta.dir, 'luts')
const lutFiles = readdirSync(lutDirectory)
  .filter((file) => file.endsWith('.json'))
  .sort()

const readLut = (file: string): LutJson =>
  JSON.parse(readFileSync(join(lutDirectory, file), 'utf8')) as LutJson

// ---------------------------------------------------------------------------
// bundled colormaps
// ---------------------------------------------------------------------------
describe('bundled colormaps', () => {
  test('include colormaps ported from the original NiiVue package', () => {
    expect(lutFiles).toContain('jet.json')
    expect(lutFiles).toContain('magma.json')
    expect(lutFiles).toContain('ct_bones.json')
    expect(lutFiles).toContain('slicer3d.json')
  })

  // lookupColorMap() carries this window so a viewer can apply it with the colormap.
  test.each(
    lutFiles.filter((file) => file.startsWith('ct_')),
  )('%s declares its Hounsfield window', (file) => {
    const { min, max } = readLut(file)
    expect(typeof min).toBe('number')
    expect(typeof max).toBe('number')
    expect(min as number).toBeLessThan(max as number)
  })

  test.each(lutFiles)('%s has valid color stops', (file) => {
    const lut = readLut(file)
    expect(isNumberArray(lut.R)).toBe(true)
    expect(isNumberArray(lut.G)).toBe(true)
    expect(isNumberArray(lut.B)).toBe(true)
    expect(isNumberArray(lut.I)).toBe(true)
    expect(isNumberArray(lut.A)).toBe(true)

    const R = lut.R as number[]
    const G = lut.G as number[]
    const B = lut.B as number[]
    const A = lut.A as number[]
    const I = lut.I as number[]

    const isLabel = Array.isArray(lut.labels)
    expect(R.length).toBeGreaterThanOrEqual(2)
    expect(G.length).toBe(R.length)
    expect(B.length).toBe(R.length)
    expect(A.length).toBe(R.length)
    expect(I.length).toBe(R.length)
    expectByteValues(R)
    expectByteValues(G)
    expectByteValues(B)
    expectByteValues(A)
    expectByteValues(I)
    expect(I[0]).toBe(0)
    // A ramp spans the whole 256-entry LUT; a label table lists its own IDs.
    if (!isLabel) {
      expect(I[I.length - 1]).toBe(255)
    }

    for (let index = 1; index < I.length; index++) {
      expect(I[index]).toBeGreaterThan(I[index - 1] as number)
    }

    if (isLabel) {
      const labelLut = makeLabelLut({ R, G, B, A, I })
      expect(labelLut.lut.length).toBeGreaterThan(0)
      expect(labelLut.min).toBe(I[0])
      expect(labelLut.max).toBe(I[I.length - 1])
    } else {
      expect(makeLut(R, G, B, A, I).length).toBe(256 * 4)
    }

    // Names are optional: an empty array still marks a label table.
    if (isLabel && (lut.labels as unknown[]).length > 0) {
      expect((lut.labels as unknown[]).length).toBe(R.length)
    }
  })

  // These were label tables before kind came from the `labels` key.
  test.each([
    'freesurfer.json',
    'itksnap.json',
    'roi_i256.json',
  ])('%s is a label table', (file) => {
    expect(Array.isArray(readLut(file).labels)).toBe(true)
  })
})

// ---------------------------------------------------------------------------
// makeLut
// ---------------------------------------------------------------------------
describe('makeLut', () => {
  test('grayscale_producesLinearRamp', () => {
    // Black (0) → White (255) across full range
    const lut = makeLut([0, 255], [0, 255], [0, 255], [255, 255], [0, 255])
    expect(lut[0]).toBe(0) // R at index 0
    expect(lut[1]).toBe(0) // G at index 0
    expect(lut[2]).toBe(0) // B at index 0
    expect(lut[3]).toBe(255) // A at index 0
    // Last entry (index 255)
    const last = 255 * 4
    expect(lut[last]).toBe(255)
    expect(lut[last + 1]).toBe(255)
    expect(lut[last + 2]).toBe(255)
  })

  test('twoStops_interpolatesCorrectly', () => {
    // Red at 0, Blue at 255
    const lut = makeLut([255, 0], [0, 0], [0, 255], [255, 255], [0, 255])
    // Midpoint (index 128)
    const mid = 128 * 4
    // Should be roughly half-way between red and blue
    expect(lut[mid]).toBeGreaterThan(100) // R declining
    expect(lut[mid]).toBeLessThan(140)
    expect(lut[mid + 2]).toBeGreaterThan(100) // B increasing
    expect(lut[mid + 2]).toBeLessThan(140)
  })
})

// ---------------------------------------------------------------------------
// makeLabelLut
// ---------------------------------------------------------------------------
describe('makeLabelLut', () => {
  test('setsBackgroundTransparent', () => {
    const cm = {
      R: [0, 255, 0],
      G: [0, 0, 255],
      B: [0, 0, 0],
      A: undefined as unknown as number[],
      I: [0, 1, 2],
    }
    const result = makeLabelLut(cm)
    // Index 0 (background) should be transparent
    expect(result.lut[3]).toBe(0) // alpha of first entry
    // Index 1 should be opaque (default alphaFill=255)
    expect(result.lut[4 + 3]).toBe(255)
  })

  test('mismatchedArrayLengths_throws', () => {
    const cm = {
      R: [0, 255],
      G: [0],
      B: [0, 0],
      A: undefined as unknown as number[],
      I: [0, 1],
    }
    expect(() => makeLabelLut(cm)).toThrow()
  })

  test('respectsCustomAlpha', () => {
    const cm = {
      R: [0, 255],
      G: [0, 0],
      B: [0, 0],
      A: [0, 128],
      I: [0, 1],
    }
    const result = makeLabelLut(cm)
    expect(result.lut[3]).toBe(0) // index 0: custom A=0
    expect(result.lut[4 + 3]).toBe(128) // index 1: custom A=128
  })

  test('setsMinMax', () => {
    const cm = {
      R: [255, 0, 0],
      G: [0, 255, 0],
      B: [0, 0, 255],
      A: undefined as unknown as number[],
      I: [5, 6, 7],
    }
    const result = makeLabelLut(cm)
    expect(result.min).toBe(5)
    expect(result.max).toBe(7)
  })
})

describe('invertLut', () => {
  test('reversesColorsEndForEnd', () => {
    const lut = new Uint8ClampedArray([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
    const inverted = invertLut(lut)
    expect(Array.from(inverted)).toEqual([
      9, 10, 11, 4, 5, 6, 7, 8, 1, 2, 3, 12,
    ])
  })

  test('leavesTheAlphaRampInPlace', () => {
    // Index 0 must stay transparent, or every voxel below calMin would paint.
    const lut = new Uint8ClampedArray([10, 20, 30, 0, 40, 50, 60, 255])
    const inverted = invertLut(lut)
    expect(inverted[3]).toBe(0)
    expect(inverted[7]).toBe(255)
  })

  test('leavesTheInputUntouched', () => {
    const lut = new Uint8ClampedArray([1, 2, 3, 4, 5, 6, 7, 8])
    const before = Array.from(lut)
    invertLut(lut)
    expect(Array.from(lut)).toEqual(before)
  })

  test('isItsOwnInverse', () => {
    const lut = makeLut([0, 255], [0, 128], [255, 0], [255, 255], [0, 255])
    expect(Array.from(invertLut(invertLut(lut)))).toEqual(Array.from(lut))
  })

  test('lutrgba8AppliesTheInversionOnRequest', () => {
    // Gray is a real 256-entry ramp, which is enough to check the `invert`
    // argument is threaded through.
    log.setLogLevel('silent')
    const plain = lutrgba8('gray')
    const inverted = lutrgba8('gray', true)
    log.setLogLevel('info')
    expect(Array.from(inverted)).toEqual(Array.from(invertLut(plain)))
    // Gray ramps dark to light, so inverting swaps the ends.
    expect(inverted[0]).toBe(plain[plain.length - 4])
  })
})

// ---------------------------------------------------------------------------
// colormapKey
// ---------------------------------------------------------------------------
describe('colormapKey', () => {
  // The orient caches key their colormap textures on this, so re-registering a
  // name must change it, or a volume keeps drawing the replaced colors.
  log.setLogLevel('silent')
  const red = { R: [0, 255], G: [0, 0], B: [0, 0] }
  const green = { R: [0, 0], G: [0, 255], B: [0, 0] }

  test('isEmptyForNoColormap', () => {
    expect(colormapKey(undefined)).toBe('')
    expect(colormapKey('')).toBe('')
  })

  test('isStableUntilTheNameIsReRegistered', () => {
    addColormap('keyTestA', red)
    const first = colormapKey('keyTestA')
    expect(colormapKey('keyTestA')).toBe(first)
    addColormap('keyTestA', green)
    expect(colormapKey('keyTestA')).not.toBe(first)
  })

  test('tracksTheCanonicalName', () => {
    // addColormap upper-cases the first letter, so both spellings resolve to
    // the same entry and a re-registration under either moves both keys.
    const lower = colormapKey('keyTestB')
    const upper = colormapKey('KeyTestB')
    addColormap('KeyTestB', red)
    expect(colormapKey('keyTestB')).not.toBe(lower)
    expect(colormapKey('KeyTestB')).not.toBe(upper)
  })

  test('leavesOtherNamesAlone', () => {
    const other = colormapKey('keyTestC')
    addColormap('keyTestD', red)
    expect(colormapKey('keyTestC')).toBe(other)
  })

  test('restoresWhatASnapshotSaw', () => {
    // A cancelled document puts back the colormaps it replaced or added.
    addColormap('keyTestE', red)
    const key = colormapKey('keyTestE')
    const saved = snapshotColormaps(['keyTestE', 'keyTestF'])
    addColormap('keyTestE', green)
    addColormap('keyTestF', green)
    restoreColormaps(saved)
    expect(colormapKey('keyTestE')).toBe(key)
    expect(lookupColorMap('keyTestE')?.R).toEqual(red.R)
    expect(lookupColorMap('keyTestF')).toBeNull()
    expect(Object.keys(customColormaps())).not.toContain('KeyTestF')
  })
})

// ---------------------------------------------------------------------------
// colormap kinds
// ---------------------------------------------------------------------------
describe('colormap kinds', () => {
  // The registry also holds the bundled LUTs; these tests register their own.
  log.setLogLevel('silent')
  addColormap('kindRamp', { R: [0, 255], G: [0, 255], B: [0, 255] })
  addColormap('kindAtlas', {
    R: [0, 255, 0],
    G: [0, 0, 255],
    B: [0, 0, 0],
    labels: ['air', 'left', 'right'],
  })
  addColormap('kindWide', {
    R: [0, 9],
    G: [0, 9],
    B: [0, 9],
    I: [0, 2035],
    labels: [],
  })

  test('aLabelsArrayMakesALabelColormap', () => {
    expect(isLabelColormap('kindAtlas')).toBe(true)
    expect(isLabelColormap('kindRamp')).toBe(false)
    expect(isLabelColormap('Random')).toBe(true)
    expect(isLabelColormap('noSuchMap')).toBe(false)
  })

  test('namesFilterByKind', () => {
    expect(colormapNames('label')).toContain('KindAtlas')
    expect(colormapNames('label')).not.toContain('KindRamp')
    expect(colormapNames('continuous')).toContain('KindRamp')
    expect(colormapNames()).toEqual(
      expect.arrayContaining(['KindAtlas', 'KindRamp']),
    )
  })

  test('aLabelTableDefaultsItsIndicesToItsEntries', () => {
    const lut = labelLutFor('kindAtlas')
    expect(lut?.min).toBe(0)
    expect(lut?.max).toBe(2)
    expect(lut?.labels).toEqual(['air', 'left', 'right'])
  })

  test('aLabelTableKeepsIdZeroTransparentByDefault', () => {
    const lut = labelLutFor('kindAtlas')
    expect(lut?.lut[3]).toBe(0)
    expect(lut?.lut[7]).toBe(255)
  })

  test('aLabelTableMayHoldASingleEntry', () => {
    expect(() =>
      addColormap('kindOne', { R: [255], G: [0], B: [0], labels: ['mask'] }),
    ).not.toThrow()
    expect(() =>
      addColormap('kindRampOne', { R: [255], G: [0], B: [0] }),
    ).toThrow()
  })

  test('drawingsTakeLabelTablesWithIdsUpTo255', () => {
    addColormap('kindNegative', {
      R: [0, 255],
      G: [0, 0],
      B: [0, 0],
      I: [-1, 0],
      labels: ['below', 'air'],
    })
    expect(isDrawingColormap('kindNegative')).toBe(false)
    expect(isDrawingColormap('kindAtlas')).toBe(true)
    expect(isDrawingColormap('kindWide')).toBe(false)
    expect(isDrawingColormap('kindRamp')).toBe(false)
    expect(drawingColormapNames()).toContain('KindAtlas')
    expect(drawingColormapNames()).not.toContain('KindWide')
  })

  test('aLabelTableSpanIsCappedSoAFewEntriesCannotAskForGigabytes', () => {
    const wide = (hi: number) => () =>
      addColormap('kindHuge', {
        R: [0, 0],
        G: [0, 0],
        B: [0, 0],
        I: [0, hi],
        labels: [],
      })
    expect(wide(300_000_000)).toThrow()
    expect(wide(300_000)).not.toThrow()
    expect(wide(Number.NaN)).not.toThrow() // span comes from the finite ID
    const allNaN = () =>
      addColormap('kindNaN', {
        R: [0],
        G: [0],
        B: [0],
        I: [Number.NaN],
        labels: [],
      })
    expect(allNaN).toThrow()
  })

  test('aDenseTableTooLargeToSpreadStillListsDrawingColormaps', () => {
    const n = 2_000_000 // past Bun's argument limit (V8 throws near 120k)
    const ids = Array.from({ length: n }, (_, i) => i)
    addColormap('kindDense', { R: ids, G: ids, B: ids, labels: [] })
    expect(drawingColormapNames()).not.toContain('KindDense')
    // The registry outlives this file under bun test, and a document embeds
    // every runtime colormap: shrink the table so later files do not
    // serialize 2M entries.
    addColormap('kindDense', { R: [0], G: [0], B: [0], labels: [] })
  })

  test('aContinuousColormapHasNoLabelLut', () => {
    expect(labelLutFor('kindRamp')).toBeNull()
    expect(labelLutFor(undefined)).toBeNull()
  })

  test('onlyRuntimeColormapsAreCustom', () => {
    const custom = customColormaps()
    expect(Object.keys(custom)).toContain('KindAtlas')
    expect(Object.keys(custom)).not.toContain('Random')
  })
})

// ---------------------------------------------------------------------------
// generated Random palette
// ---------------------------------------------------------------------------
describe('Random palette', () => {
  test('aNaNRangeDoesNotThrow', () => {
    expect(labelLutFor('Random', [Number.NaN, Number.NaN])?.max).toBe(255)
  })

  test('coversIds0To255WhateverTheRange', () => {
    // A segmentation can add IDs above the ones the file held at load.
    const lut = labelLutFor('Random', [0, 3])
    expect(lut?.min).toBe(0)
    expect(lut?.max).toBe(255)
    expect(lut?.lut[4 * 200 + 3]).toBe(255)
  })

  test('aRangeWithAnExtremeOrInfiniteEndStillKeeps0To255', () => {
    // A float volume with a fill value such as -3.4e38 once looped forever.
    for (const range of [
      [-1e7, 10],
      [-3.4e38, 10],
      [Number.NEGATIVE_INFINITY, 10],
      [0, 1e20],
      [0, Number.POSITIVE_INFINITY],
    ] as [number, number][]) {
      const lut = labelLutFor('Random', range)
      expect(lut?.min).toBeLessThanOrEqual(0)
      expect(lut?.max).toBeGreaterThanOrEqual(255)
    }
  })

  test('aCappedPaletteIsNotRebuiltOnEveryGrowth', () => {
    const wide = labelLutFor('Random', [-1e7, 10])
    expect(grownLabelLut('Random', wide, [-1e8, 10])).toBeNull()
  })

  test('isGeneratedLabelColormapNamesOnlyTheRandomPalette', () => {
    expect(isGeneratedLabelColormap('random')).toBe(true)
    expect(isGeneratedLabelColormap('gray')).toBe(false)
    expect(isGeneratedLabelColormap(undefined)).toBe(false)
  })

  test('spansTheVolumeRangeSoEveryIdHasAColour', () => {
    // FreeSurfer aparc+aseg: cortical parcels run past 2000.
    const lut = labelLutFor('Random', [0, 2035])
    expect(lut?.min).toBe(0)
    expect(lut?.max).toBe(2035)
    const alpha = (id: number) => lut?.lut[4 * id + 3]
    expect(alpha(0)).toBe(0)
    expect(alpha(2035)).toBe(255)
  })

  test('givesAnIdTheSameColourWhateverTheRange', () => {
    const a = labelLutFor('Random', [0, 50])
    const b = labelLutFor('Random', [0, 3000])
    expect(Array.from(a?.lut.slice(4 * 17, 4 * 18) ?? [])).toEqual(
      Array.from(b?.lut.slice(4 * 17, 4 * 18) ?? []),
    )
  })

  test('handlesRangesPastTheSpreadArgumentLimit', () => {
    const lut = labelLutFor('Random', [0, 500_000])
    expect(lut?.max).toBe(500_000)
  })
})

// ---------------------------------------------------------------------------
// label LUT texture layout
// ---------------------------------------------------------------------------
describe('labelLutTexels', () => {
  test('wrapsIntoRowsSoWideRangesFitAnyGpu', () => {
    const n = 16_000
    const texels = labelLutTexels(new Uint8ClampedArray(n * 4).fill(7))
    expect(texels.width).toBe(LABEL_LUT_WIDTH)
    expect(texels.height).toBe(Math.ceil(n / LABEL_LUT_WIDTH))
    expect(texels.data.length).toBe(texels.width * texels.height * 4)
    // Entry i sits at column i % width, row i / width.
    const i = 300
    expect(texels.data[4 * i]).toBe(7)
    expect(texels.data[4 * n]).toBe(0)
  })

  test('aSmallTableIsOneRow', () => {
    expect(labelLutTexels(new Uint8ClampedArray(8 * 4)).height).toBe(1)
  })
})

describe('withColormapWindow', () => {
  test('a CT colormap without calMin/calMax gets its bundled window', () => {
    const opts: { colormap: string; calMin?: number; calMax?: number } = {
      colormap: 'ct_kidneys',
    }
    expect(withColormapWindow(opts)).toEqual({
      colormap: 'ct_kidneys',
      calMin: 114,
      calMax: 302,
    })
  })

  test('a given bound wins and the map fills the other; NaN stays', () => {
    const win = (o: { colormap: string; calMin?: number; calMax?: number }) =>
      withColormapWindow(o)
    expect(win({ colormap: 'ct_kidneys', calMin: -1024 })).toEqual({
      colormap: 'ct_kidneys',
      calMin: -1024,
      calMax: 302,
    })
    const nan = win({ colormap: 'ct_kidneys', calMax: Number.NaN })
    expect(nan.calMin).toBe(114)
    expect(nan.calMax).toBeNaN()
    // JSON callers send null for the same request.
    const fromJson = JSON.parse('{"colormap":"ct_kidneys","calMin":null}')
    expect(win(fromJson).calMin).toBeNull()
  })

  test('both bounds, unknown colormaps, or no colormap pass through', () => {
    const both = { colormap: 'ct_kidneys', calMin: 1, calMax: 2 }
    expect(withColormapWindow(both)).toBe(both)
    expect(withColormapWindow({ colormap: 'noSuchMap' })).toEqual({
      colormap: 'noSuchMap',
    })
    const none = { calMax: 5 }
    expect(withColormapWindow(none)).toBe(none)
  })
})

describe('resolveDefaultWindow', () => {
  test('a non-finite bound becomes the robust window', () => {
    const vol = { calMin: Number.NaN, calMax: 7, robustMin: 1, robustMax: 9 }
    resolveDefaultWindow(vol)
    expect([vol.calMin, vol.calMax]).toEqual([1, 7])
    vol.calMax = Number.POSITIVE_INFINITY
    resolveDefaultWindow(vol)
    expect([vol.calMin, vol.calMax]).toEqual([1, 9])
  })
})

describe('shownLabelLut', () => {
  const lut = { lut: new Uint8ClampedArray(4 * 4).fill(200), min: 10, max: 13 }

  test('hidesLabelValuesByAlphaOnly', () => {
    const vol = { colormapLabel: lut, hiddenLabels: [11, 13, 99, 10.5] }
    const shown = shownLabelLut(vol)
    expect(Array.from(shown?.lut ?? [])).toEqual([
      200, 200, 200, 200, 200, 200, 200, 0, 200, 200, 200, 200, 200, 200, 200,
      0,
    ])
    expect(lut.lut[7]).toBe(200) // source untouched
  })

  test('returnsSourceWhenNothingHidden', () => {
    expect(shownLabelLut({ colormapLabel: lut })).toBe(lut)
    expect(shownLabelLut({ colormapLabel: lut, hiddenLabels: [] })).toBe(lut)
    expect(shownLabelLut({ colormapLabel: null, hiddenLabels: [1] })).toBeNull()
  })

  test('newObjectOnlyWhenHiddenSetChanges', () => {
    const vol = { colormapLabel: lut, hiddenLabels: [12] }
    const a = shownLabelLut(vol)
    expect(shownLabelLut(vol)).toBe(a)
    vol.hiddenLabels = [12, 11]
    expect(shownLabelLut(vol)).not.toBe(a)
  })

  test('selectedLabelsDimTheOthersAndHiddenStillWins', () => {
    const vol = {
      colormapLabel: lut,
      selectedLabels: [11, 13],
      hiddenLabels: [13],
    }
    const alpha = Array.from(shownLabelLut(vol)?.lut ?? []).filter(
      (_, i) => i % 4 === 3,
    )
    expect(alpha).toEqual([50, 200, 50, 0])
    vol.hiddenLabels = []
    vol.selectedLabels = [12]
    const next = Array.from(shownLabelLut(vol)?.lut ?? []).filter(
      (_, i) => i % 4 === 3,
    )
    expect(next).toEqual([50, 50, 200, 50])
  })
})

describe('addColormap keeps cinematic keys', () => {
  test('keepsWindowAndTransferFunctionKeysAsCopies', () => {
    const cmap = {
      R: [0, 255],
      G: [0, 255],
      B: [0, 255],
      min: -1000,
      max: 1500,
      E: [0, 255],
      gradient: { lo: 20, hi: 200 },
      labelBlend: 0.5,
    }
    addColormap('cinematicKeysA', cmap)
    cmap.gradient.lo = 99
    const def = lookupColorMap('cinematicKeysA')
    expect(def?.min).toBe(-1000)
    expect(def?.max).toBe(1500)
    expect(def?.E).toEqual([0, 255])
    expect(def?.gradient).toEqual({ lo: 20, hi: 200 })
    expect(def?.labelBlend).toBe(0.5)
  })

  test('keepsLabelMaterialKeysAndDropsAnEmptyWindow', () => {
    addColormap('cinematicKeysB', {
      R: [0, 200],
      G: [0, 100],
      B: [0, 50],
      labels: ['', 'a'],
      lo: [0, 30],
      hi: [0, 70],
      surface: [0, 190],
      normalize: [[[1], 100]],
      min: 0,
      max: 0,
    })
    const def = lookupColorMap('cinematicKeysB')
    expect(def?.lo).toEqual([0, 30])
    expect(def?.surface).toEqual([0, 190])
    expect(def?.normalize).toEqual([[[1], 100]])
    expect(def?.min).toBeUndefined()
  })
})
