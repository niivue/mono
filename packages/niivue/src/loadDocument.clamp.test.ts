import { expect, test } from 'bun:test'
import NiiVue from '@/index'
import { UI_DEFAULTS } from '@/NVConstants'
import * as NVDocument from '@/NVDocument'
import type { NiiVueOptions } from '@/NVTypes'
import { documentFile } from '@/testing/headless'

// loadDocument writes settings straight into the model, past the setters, so it
// must apply their clamps itself (#387).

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
    'volumeOpacityCorrection',
    'volumeGradientOpacity',
    'volumeSilhouette',
    'volumeLayerDepthFade',
    'meshXRay',
    'meshCrosscutWidth',
    'rulerWidth',
    'rulerTickWidth',
    'rulerTickLength',
    'rulerTickGap',
    'rulerFontSize',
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

// loadDocument writes the model directly, so it must store what the setter would.
test('document settings are clamped exactly like their setters', async () => {
  const paths: [string, string][] = [
    ['gamma', 'scene.gamma'],
    ['volumeSampleRate', 'volume.sampleRate'],
    ['volumeRenderMode', 'volume.renderMode'],
    ['volumeLodBrightnessCompensation', 'volume.lodBrightnessCompensation'],
    ['volumeLodOpacityCompensation', 'volume.lodOpacityCompensation'],
    ['volumeOpacityCorrection', 'volume.opacityCorrection'],
    ['volumeGradientOpacity', 'volume.gradientOpacity'],
    ['volumeSilhouette', 'volume.silhouette'],
    ['volumeLayerDepthFade', 'volume.layerDepthFade'],
    ['meshXRay', 'mesh.xRay'],
    ['meshCrosscutWidth', 'mesh.crosscutWidth'],
    ['rotation2D', 'layout.rotation2D'],
    ['rulerWidth', 'ui.rulerWidth'],
    ['rulerTickWidth', 'ui.rulerTickWidth'],
    ['rulerTickLength', 'ui.rulerTickLength'],
    ['rulerTickGap', 'ui.rulerTickGap'],
    ['rulerFontSize', 'ui.rulerFontSize'],
    ['rulerUnits', 'ui.rulerUnits'],
    ['graphLineWidth', 'ui.graph.lineWidth'],
    ['graphLineAlpha', 'ui.graph.lineAlpha'],
    ['drawPenSize', 'draw.penSize'],
    ['drawOpacity', 'draw.opacity'],
    ['drawClickToSegmentTolerance', 'draw.clickToSegmentTolerance'],
  ]
  const mismatches: string[] = []
  for (const [k, path] of paths) {
    for (const bad of [Number.NaN, -3, 45, 1e9]) {
      const viaSetter = new NiiVue({ backend: 'webgl2' }) as unknown as Record<
        string,
        unknown
      >
      viaSetter[k] = bad
      const nv = new NiiVue({ backend: 'webgl2' })
      // Bypass the setter to write a document holding the bad value.
      const keys = path.split('.')
      const last = keys.pop() as string
      let obj = nv.model as unknown as Record<string, unknown>
      for (const key of keys) obj = obj[key] as Record<string, unknown>
      obj[last] = bad
      await nv.loadDocument(documentFile(nv.serializeDocument(), 'bad.nvd'))
      const got = (nv as unknown as Record<string, unknown>)[k]
      if (!Bun.deepEquals(got, viaSetter[k])) {
        mismatches.push(`${k}(${bad}): ${got} vs ${viaSetter[k]}`)
      }
    }
  }
  expect(mismatches).toEqual([])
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
