import { expect, test } from 'bun:test'
import type { ColorMap, default as NiiVue } from '@niivue/niivue'
import { VOLUME_RENDER_MODE } from '@niivue/niivue'
import {
  applyCinematicLook,
  cinematicLooks,
  extractedT1Look,
} from './cinematicLooks'
import { shownPreset, togglePreset } from './vrPresets'

const registry = new Map<string, ColorMap>()
let registrations = 0
const canonical = (name: string) => name.charAt(0).toUpperCase() + name.slice(1)
function pane(robustMax = 100) {
  const nv = {
    volumes: [
      {
        hdr: { scl_slope: 1, scl_inter: 0 },
        robustMin: 0,
        robustMax,
        globalMin: 0,
        colormap: 'gray',
        calMin: -160,
        calMax: 240,
      },
    ],
    volumeRenderMode: VOLUME_RENDER_MODE.CINEMATIC as number,
    volumeCinematic: { colormap: '', labelMode: 'unlabeled' },
    drawingVolume: null as object | null,
    drawingGeneration: 0,
    // Names are stored capitalised, as core stores them.
    hasColormap: (name: string) => registry.has(canonical(name)),
    addColormap: (name: string, cmap: ColorMap) => {
      registrations++
      registry.set(canonical(name), cmap)
      return canonical(name)
    },
    setVolume: async (_: number, change: object) => {
      Object.assign(nv.volumes[0] as object, change)
    },
  }
  return { nv, asNiiVue: nv as unknown as NiiVue }
}

test('a look never touches the display the 2D slices share', () => {
  const { nv, asNiiVue } = pane()
  const before = { ...nv.volumes[0] }
  applyCinematicLook(asNiiVue, 'CT', undefined)
  expect(nv.volumeCinematic).toEqual({
    colormap: 'niivue_cine_skin_bone',
    labelMode: 'none',
  })
  nv.drawingVolume = {}
  applyCinematicLook(asNiiVue, 'CT', undefined)
  expect(nv.volumeCinematic).toEqual({
    colormap: 'niivue_cine_ct_labels',
    labelMode: 'unlabeled',
  })
  // Registering it again would restart the render in every pane showing it.
  const count = registrations
  applyCinematicLook(asNiiVue, 'CT', undefined)
  expect(registrations).toBe(count)
  // A CT preset is a cinematic look too; it keeps the segments.
  applyCinematicLook(asNiiVue, 'CT', 'CT-Lung')
  expect(nv.volumeCinematic).toEqual({
    colormap: 'ct_airways',
    labelMode: 'unlabeled',
  })
  expect({ ...nv.volumes[0] }).toEqual({ ...before })
  // A label look whose segmentation closed falls back to the default.
  nv.drawingVolume = null
  applyCinematicLook(asNiiVue, 'CT', 'Labels only')
  expect(nv.volumeCinematic.colormap).toBe('niivue_cine_skin_bone')
})

test('each scan keeps its own MR fit in the shared registry', () => {
  const [a, b] = [pane(100), pane(5000)]
  applyCinematicLook(a.asNiiVue, 'MR', undefined)
  applyCinematicLook(b.asNiiVue, 'MR', undefined)
  const max = (p: typeof a) =>
    registry.get(canonical(p.nv.volumeCinematic.colormap))?.max
  expect([max(a), max(b)]).toEqual([100, 5000])
  const count = registrations
  applyCinematicLook(pane(100).asNiiVue, 'MR', undefined)
  expect(registrations).toBe(count)
  // PET and the rest keep their own colormap.
  expect(cinematicLooks('PT', false)).toEqual([])
})

test('the T1 look places grey and white matter on their own peaks', () => {
  const img = new Float32Array(3000)
  // CSF 20, grey 50, white 90, spread a little; the rest is background.
  for (let i = 0; i < 2400; i++)
    img[i] = ([20, 50, 90][i % 3] as number) + ((i >> 2) % 5) - 2
  const look = extractedT1Look({
    img,
    hdr: { scl_slope: 1, scl_inter: 0 },
    nVox3D: img.length,
    globalMin: 0,
    robustMin: 0,
    robustMax: 92,
  } as unknown as Parameters<typeof extractedT1Look>[0])
  expect(look.min).toBeGreaterThan(22)
  expect(look.min).toBeLessThan(52)
  expect(Math.abs((look.max ?? 0) - 90)).toBeLessThan(1)
})

test('a CT preset picked again brings back the display before any preset', () => {
  const { nv } = pane()
  const vol = nv.volumes[0] as (typeof nv.volumes)[number]
  const target = nv as unknown as Parameters<typeof togglePreset>[0]
  let prior: ReturnType<typeof togglePreset>
  const pick = (name: string, picked = name) => {
    prior = togglePreset(target, name, shownPreset(vol.colormap, picked), prior)
  }
  pick('CT-Lung')
  Object.assign(vol, { calMin: -900, calMax: -300 }) // the preset's window
  pick('CT-Muscle', 'CT-Lung')
  expect(vol.colormap).toBe('ct_muscles')
  pick('CT-Muscle')
  expect([vol.colormap, vol.calMin, vol.calMax]).toEqual(['gray', -160, 240])
  // Hung with a preset: there is no display before it.
  vol.colormap = 'ct_bones'
  pick('CT-Bone')
  expect([vol.colormap, vol.calMin]).toEqual(['gray', Number.NaN])
})
