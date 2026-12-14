import type { ColorMap, NVImage } from '@/NVTypes'

export type CinematicPresetScan = Pick<
  NVImage,
  'img' | 'hdr' | 'nVox3D' | 'globalMin' | 'robustMin' | 'robustMax'
>

export const CINEMATIC_CT_PRESETS = {
  cr_skin_bone: {
    min: -1000,
    max: 1500,
    I: [0, 61, 87, 96, 104, 114, 128, 173, 255],
    R: [0, 0, 210, 230, 200, 215, 235, 245, 255],
    G: [0, 0, 150, 175, 95, 130, 215, 235, 250],
    B: [0, 0, 120, 145, 85, 105, 180, 215, 240],
    A: [0, 0, 0, 3, 4, 0, 50, 200, 255],
    E: [0, 0, 0, 40, 25, 0, 200, 255, 255],
    S: [0, 0, 0, 50, 20, 0, 160, 200, 220],
    gradient: { lo: 20, hi: 200 },
    gMax: 1000,
    shininess: 40,
  },
  cr_bone: {
    min: 0,
    max: 2000,
    I: [0, 19, 32, 76, 255],
    R: [0, 220, 230, 242, 255],
    G: [0, 190, 205, 232, 252],
    B: [0, 150, 165, 210, 245],
    A: [0, 0, 40, 220, 255],
    E: [0, 0, 220, 255, 255],
    S: [0, 0, 200, 220, 230],
    gradient: { lo: 30, hi: 300 },
    gMax: 1000,
    shininess: 60,
  },
  // labelBlend: the scan shapes the tissue and the segment colour tints it.
  cr_ct_mod: {
    min: -1000,
    max: 1500,
    I: [0, 10, 26, 56, 98, 105, 113, 124, 143, 255],
    R: [0, 200, 210, 200, 200, 205, 210, 215, 225, 235],
    G: [0, 170, 175, 160, 150, 150, 155, 175, 210, 225],
    B: [0, 165, 170, 150, 130, 130, 135, 150, 185, 205],
    A: [0, 0, 12, 0, 0, 45, 80, 120, 200, 255],
    E: [0, 0, 30, 0, 0, 140, 170, 210, 250, 255],
    S: [0, 0, 10, 0, 0, 40, 60, 90, 120, 130],
    gradient: { lo: 20, hi: 200 },
    gMax: 1000,
    shininess: 30,
    labelBlend: 0.75,
  },
} satisfies Record<string, ColorMap>

/** [intensity, rgb, interior alpha, edge alpha, specular] */
type Stop = [number, [number, number, number], number, number, number]

function fitted(stops: Stop[]): ColorMap {
  const min = stops[0]?.[0] ?? 0
  const max = stops.at(-1)?.[0] ?? 1
  const range = Math.max(max - min, 1e-6)
  return {
    min,
    max: min + range,
    I: stops.map(([v]) => Math.round(((v - min) / range) * 255)),
    R: stops.map((s) => s[1][0]),
    G: stops.map((s) => s[1][1]),
    B: stops.map((s) => s[1][2]),
    A: stops.map((s) => s[2]),
    E: stops.map((s) => s[3]),
    S: stops.map((s) => s[4]),
    // Gradients are in intensity/mm, so the ramp scales with the window.
    gradient: { lo: 0.05 * range, hi: 0.3 * range },
    gMax: range,
    shininess: 30,
  }
}

/** Greyscale cinematic preset fitted to a scan's robust range. */
export function buildCinematicDefaultPreset(
  vol: CinematicPresetScan,
): ColorMap {
  const lo = vol.robustMin ?? 0
  const range = Math.max((vol.robustMax ?? 1) - lo, 1e-6)
  const grey = (
    f: number,
    v: number,
    a: number,
    e: number,
    s: number,
  ): Stop => [lo + f * range, [v, v, v], a, e, s]
  return fitted([
    grey(0, 0, 0, 0, 0),
    grey(0.1, 90, 0, 0, 0),
    grey(0.3, 150, 25, 140, 40),
    grey(0.65, 205, 70, 210, 80),
    grey(1, 245, 150, 255, 100),
  ])
}

/** Three-class Otsu: the two bin indices that best split `hist`. */
function otsu3(hist: Float64Array): [number, number] {
  const n = hist.length
  const w = new Float64Array(n + 1)
  const m = new Float64Array(n + 1)
  for (let i = 0; i < n; i++) {
    w[i + 1] = w[i] + hist[i]
    m[i + 1] = m[i] + i * hist[i]
  }
  const score = (a: number, b: number): number => {
    const mass = w[b] - w[a]
    if (mass <= 0) return 0
    const mean = m[b] - m[a]
    return (mean * mean) / mass
  }
  let best = -1
  let split: [number, number] = [1, 2]
  for (let a = 1; a < n - 1; a++) {
    for (let b = a + 1; b < n; b++) {
      const s = score(0, a) + score(a, b) + score(b, n)
      if (s > best) {
        best = s
        split = [a, b]
      }
    }
  }
  return split
}

/**
 * Flesh-toned grey and white matter placed by a three-class Otsu split
 * (CSF, grey, white) of non-background voxels. Intended for brain-extracted T1.
 */
export function buildCinematicExtractedT1Preset(
  vol: CinematicPresetScan,
): ColorMap {
  const { img } = vol
  if (!img) return buildCinematicDefaultPreset(vol)
  const slope = vol.hdr.scl_slope || 1
  const inter = vol.hdr.scl_inter || 0
  const lo = vol.globalMin ?? 0
  const BINS = 256
  // Bin to the robust top, so a few bright voxels do not squeeze the classes.
  const top = Math.max(vol.robustMax ?? 1, lo + 1e-6)
  const scale = (BINS - 1) / (top - lo)
  const hist = new Float64Array(BINS)
  const n = vol.nVox3D ?? img.length
  for (let i = 0; i < n; i++) {
    const v = Number(img[i]) * slope + inter
    if (!(v > lo)) continue // background (and NaN)
    const bin = Math.min(BINS - 1, Math.floor((v - lo) * scale))
    hist[bin] += 1
  }
  const [b1, b2] = otsu3(hist)
  const value = (bin: number) => lo + bin / scale
  const mean = (a: number, b: number) => {
    let mass = 0
    let sum = 0
    for (let i = a; i < b; i++) {
      mass += hist[i]
      sum += i * hist[i]
    }
    return value(mass > 0 ? sum / mass : (a + b) / 2)
  }
  const csfGm = value(b1)
  const gm = mean(b1, b2)
  const GM: Stop[1] = [135, 80, 56]
  const WM: Stop[1] = [185, 156, 128]
  return fitted([
    [csfGm, [0, 0, 0], 0, 0, 0],
    // Edges stay below opaque: one opaque step shows as wood grain.
    [0.5 * (csfGm + gm), [70, 40, 28], 80, 50, 5],
    [gm, GM, 255, 190, 10],
    [value(b2), GM, 255, 220, 10],
    [mean(b2, BINS), WM, 255, 255, 15],
  ])
}
