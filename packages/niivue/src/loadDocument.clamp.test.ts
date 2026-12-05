import { expect, test } from 'bun:test'
import NiiVue from '@/index'
import { UI_DEFAULTS } from '@/NVConstants'
import * as NVDocument from '@/NVDocument'
import type { NiiVueOptions, RulerUnits } from '@/NVTypes'
import { documentFile } from '@/testing/headless'

// loadDocument writes settings straight into the model, past the setters, so it
// must apply their clamps itself (#387).

test('a document cannot set an out-of-range sampleRate or renderMode', async () => {
  const nv = new NiiVue({ backend: 'webgl2' })
  const out: [number, number][] = []
  for (const bad of [0, Number.NaN, 1e9]) {
    // Bypass the setters to write a document holding the bad values.
    nv.model.volume.sampleRate = bad
    nv.model.volume.renderMode = bad
    const doc = nv.serializeDocument()
    await nv.loadDocument(documentFile(doc, 'bad.nvd'))
    out.push([nv.volumeSampleRate, nv.volumeRenderMode])
  }
  expect(out).toEqual([
    [1, 0],
    [2, 0],
    [4, 0],
  ])
})

test('a document cannot set the other clamped settings out of range', async () => {
  const nv = new NiiVue({ backend: 'webgl2' })
  const out: number[][] = []
  for (const bad of [Number.NaN, -3, 1e9]) {
    // Bypass the setters to write a document holding the bad values.
    const m = nv.model
    m.scene.gamma = bad
    m.volume.lodBrightnessCompensation = bad
    m.volume.lodOpacityCompensation = bad
    m.volume.gradientOpacity = bad
    m.volume.silhouette = bad
    m.mesh.xRay = bad
    const doc = nv.serializeDocument()
    await nv.loadDocument(documentFile(doc, 'bad.nvd'))
    out.push([
      nv.gamma,
      nv.volumeLodBrightnessCompensation,
      nv.volumeLodOpacityCompensation,
      nv.volumeGradientOpacity,
      nv.volumeSilhouette,
      nv.meshXRay,
    ])
  }
  // NaN gives each setter's default; -3 and 1e9 clamp to the range ends.
  expect(out).toEqual([
    [1, 0.08, 0, 0, 0, 0],
    [0.1, 0, 0, 0, 0, 0],
    [10, 1, 1, 1, 1, 1],
  ])
})

// The constructor and loadDocument bypass the meshCrosscutWidth setter, so
// they must apply its clamp themselves.
test('meshCrosscutWidth is clamped by the constructor and a document', async () => {
  const out: number[][] = []
  for (const bad of [Number.NaN, -3, 2.5]) {
    const nv = new NiiVue({ backend: 'webgl2', meshCrosscutWidth: bad })
    const fromCtor = nv.meshCrosscutWidth
    // Bypass the setter to write a document holding the bad value.
    nv.model.mesh.crosscutWidth = bad
    const doc = nv.serializeDocument()
    await nv.loadDocument(documentFile(doc, 'bad.nvd'))
    out.push([fromCtor, nv.meshCrosscutWidth])
  }
  expect(out).toEqual([
    [4, 4],
    [0, 0],
    [2.5, 2.5],
  ])
})

// The constructor and loadDocument bypass the ruler size setters too.
test('ruler sizes are clamped by the constructor and a document', async () => {
  const out: number[][] = []
  for (const bad of [Number.NaN, -3]) {
    const nv = new NiiVue({
      backend: 'webgl2',
      rulerWidth: bad,
      rulerTickWidth: bad,
      rulerTickLength: bad,
      rulerTickGap: bad,
      rulerFontSize: bad,
    })
    const sizes = () => [
      nv.rulerWidth,
      nv.rulerTickWidth,
      nv.rulerTickLength,
      nv.rulerTickGap,
      nv.rulerFontSize,
    ]
    const fromCtor = sizes()
    // Bypass the setters to write a document holding the bad values.
    Object.assign(nv.model.ui, {
      rulerWidth: bad,
      rulerTickWidth: bad,
      rulerTickLength: bad,
      rulerTickGap: bad,
      rulerFontSize: bad,
    })
    const doc = nv.serializeDocument()
    await nv.loadDocument(documentFile(doc, 'bad.nvd'))
    out.push(fromCtor, sizes())
  }
  // NaN gives the defaults; -3 clamps to 0.
  expect(out).toEqual([
    [2, 0, 6, 12, 0],
    [2, 0, 6, 12, 0],
    [0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0],
  ])
})

test('a bad layoutInset is stored as zero sides (#494)', async () => {
  const nv = new NiiVue({ backend: 'webgl2' })
  nv.layoutInset = null as never
  const fromNull = nv.layoutInset
  nv.layoutInset = [Number.NaN, -5, 10, 0]
  const fromBad = nv.layoutInset
  // A document bypasses the setter, so it must be normalized on load.
  nv.model.layout.inset = null as never
  const doc = nv.serializeDocument()
  nv.layoutInset = [1, 1, 1, 1]
  await nv.loadDocument(documentFile(doc, 'inset.nvd'))
  expect(fromNull).toEqual([0, 0, 0, 0])
  expect(fromBad).toEqual([0, 0, 10, 0])
  expect(nv.layoutInset).toEqual([0, 0, 0, 0])
})

test('a document cannot set an invalid rotation2D', async () => {
  const out: number[] = []
  for (const bad of [-90, 45, Number.NaN]) {
    const nv = new NiiVue()
    // Bypass the setter to write a document holding the bad value.
    nv.model.layout.rotation2D = bad as 0
    await nv.loadDocument(documentFile(nv.serializeDocument(), 'bad.nvd'))
    out.push(nv.rotation2D)
  }
  expect(out).toEqual([270, 90, 0])
})

test('a document restores sliceAlignment, and a bad value means world', async () => {
  const out: string[] = []
  for (const value of ['image', 'voxel', null, 1]) {
    const nv = new NiiVue()
    // Bypass the setter to write a document holding a bad value.
    nv.model.layout.sliceAlignment = value as 'image'
    const doc = nv.serializeDocument()
    nv.sliceAlignment = 'image'
    await nv.loadDocument(documentFile(doc, 'alignment.nvd'))
    out.push(nv.sliceAlignment)
  }
  expect(out).toEqual(['image', 'world', 'world', 'world'])
})

// Constructor options bypass the setters, so they must store what the setter would.
test('constructor options are clamped exactly like their setters', () => {
  const numeric = [Number.NaN, -3, 1e9]
  const cases: [string, unknown[]][] = [
    ['layoutInset', [null, 5, [Number.NaN, -1, 2, 0]]],
    ['rotation2D', numeric],
    ['sliceAlignment', [null, 1, 'x']],
    ['volumeCinematic', [null, { shadow: Number.NaN, ao: -3, maxFrames: 1e9 }]],
    ['meshThicknessOn2D', numeric],
  ]
  const keys = [
    'gamma',
    'graphLineWidth',
    'graphLineAlpha',
    'volumeSampleRate',
    'volumeRenderMode',
    'volumeLodBrightnessCompensation',
    'volumeLodOpacityCompensation',
    'volumeGradientOpacity',
    'volumeSilhouette',
    'meshXRay',
    'meshCrosscutWidth',
    'rulerWidth',
    'rulerUnits',
    'drawPenSize',
    'drawOpacity',
  ]
  for (const k of keys) cases.push([k, numeric])
  const mismatches: string[] = []
  for (const [k, bads] of cases) {
    for (const bad of bads) {
      const viaSetter = new NiiVue({ backend: 'webgl2' }) as unknown as Record<
        string,
        unknown
      >
      viaSetter[k] = bad
      const viaCtor = new NiiVue({
        backend: 'webgl2',
        [k]: bad,
      } as NiiVueOptions) as unknown as Record<string, unknown>
      if (!Bun.deepEquals(viaCtor[k], viaSetter[k])) {
        mismatches.push(`${k}(${bad}): ${viaCtor[k]} vs ${viaSetter[k]}`)
      }
    }
  }
  expect(mismatches).toEqual([])
})

test('a document cannot set ruler units, graph line or draw settings out of range', async () => {
  const nv = new NiiVue({ backend: 'webgl2' })
  const out: number[][] = []
  for (const bad of [Number.NaN, -3, 1e9]) {
    // Bypass the setters to write a document holding the bad values.
    const m = nv.model
    m.ui.rulerUnits = 'bad' as RulerUnits
    m.ui.graph.lineWidth = bad
    m.ui.graph.lineAlpha = bad
    // The draw setters pass NaN through, so test them with finite values only.
    const drawBad = Number.isNaN(bad) ? 0.5 : bad
    m.draw.penSize = drawBad
    m.draw.opacity = drawBad
    m.draw.clickToSegmentTolerance = drawBad
    const doc = nv.serializeDocument()
    await nv.loadDocument(documentFile(doc, 'bad.nvd'))
    expect(nv.rulerUnits).toBe('auto')
    out.push([
      nv.graphLineWidth,
      nv.graphLineAlpha,
      nv.drawPenSize,
      nv.drawOpacity,
      nv.drawClickToSegmentTolerance,
    ])
  }
  expect(out).toEqual([
    [1, 1, 1, 0.5, 0.5],
    [0, 0, 1, 0, 0],
    [8, 1, 1e9, 1, 1],
  ])
})

test('setting graphLineWidth on one instance leaves new instances at the default', () => {
  new NiiVue({ backend: 'webgl2' }).graphLineWidth = 3
  expect(new NiiVue({ backend: 'webgl2' }).graphLineWidth).toBe(1)
})

test('a hand-written ui.graph with null or missing line keys loads the defaults', async () => {
  const nv = new NiiVue({ backend: 'webgl2', graphLineWidth: 3 })
  const doc = NVDocument.deserialize(nv.serializeDocument())
  const hand = { ...doc, ui: { ...doc.ui, graph: { lineWidth: null } } }
  await nv.loadDocument(documentFile(JSON.stringify(hand), 'hand.nvd'))
  expect([nv.graphLineWidth, nv.graphLineAlpha]).toEqual([1, 1])
})

test('a document whose ui.graph is not an object loads with default graph settings', async () => {
  const out: unknown[] = []
  for (const bad of [null, 5, 'x', [7, 8]]) {
    const nv = new NiiVue({ backend: 'webgl2' })
    // Bypass the setters to write a document holding the bad value.
    nv.model.ui.graph = bad as unknown as typeof nv.model.ui.graph
    await nv.loadDocument(documentFile(nv.serializeDocument(), 'graph.nvd'))
    out.push(nv.model.ui.graph)
  }
  expect(out).toEqual(Array(4).fill(UI_DEFAULTS.graph))
})
