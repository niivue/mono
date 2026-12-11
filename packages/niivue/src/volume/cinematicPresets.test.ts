import { describe, expect, it } from 'bun:test'
import type { NIFTIHeader } from '@/NVTypes'
import {
  buildCinematicDefaultPreset,
  buildCinematicExtractedT1Preset,
  CINEMATIC_CT_PRESETS,
} from './cinematicPresets'

describe('cinematicPresets', () => {
  const hdr = { scl_slope: 1, scl_inter: 0 } as NIFTIHeader

  it('fits greyscale preset stops across the robust range', () => {
    const cmap = buildCinematicDefaultPreset({
      img: null,
      hdr,
      nVox3D: 0,
      globalMin: 0,
      robustMin: 20,
      robustMax: 220,
    })
    expect(cmap.min).toBe(20)
    expect(cmap.max).toBe(220)
    expect(cmap.I).toEqual([0, 26, 77, 166, 255])
    expect(cmap.gradient).toEqual({ lo: 10, hi: 60 })
  })

  it('splits a three-mode extracted T1 histogram into CSF, grey, and white matter', () => {
    const img = new Float32Array(300)
    for (let i = 0; i < 100; i++) img[i] = 10 // CSF
    for (let i = 100; i < 200; i++) img[i] = 100 // GM
    for (let i = 200; i < 300; i++) img[i] = 200 // WM
    const cmap = buildCinematicExtractedT1Preset({
      img,
      hdr,
      nVox3D: img.length,
      globalMin: 0,
      robustMin: 0,
      robustMax: 200,
    })
    expect(cmap.min).toBeGreaterThan(10)
    expect(cmap.min).toBeLessThan(100)
    expect(Math.abs((cmap.max ?? 0) - 200)).toBeLessThan(1)
    expect(cmap.I?.[0]).toBe(0)
    expect(cmap.I?.at(-1)).toBe(255)
    expect(CINEMATIC_CT_PRESETS.cr_ct_mod.labelBlend).toBe(0.75)
  })
})
