import type { default as NiiVue, NVImage } from '@niivue/niivue'

// Cornerstone volume-rendering presets (VIEWPORT_PRESETS, as named by OHIF
// hanging protocols' `displayPreset`) mapped to NiiVue's CT colormaps, which
// carry their own Hounsfield window. Presets without an analogue (MIP, MR,
// DTI) keep the default colormap and window.
export const NIIVUE_VR_PRESETS: Record<string, string> = {
  'CT-AAA': 'ct_artery',
  'CT-Air': 'ct_airways',
  'CT-Bone': 'ct_bones',
  'CT-Bones': 'ct_bones',
  'CT-Cardiac': 'ct_cardiac',
  'CT-Chest-Contrast-Enhanced': 'ct_w_contrast',
  'CT-Chest-Vessels': 'ct_vessels',
  'CT-Coronary-Arteries': 'ct_cardiac',
  'CT-Cropped-Volume-Bone': 'ct_bones',
  'CT-Fat': 'ct_soft_tissue',
  'CT-Liver-Vasculature': 'ct_vessels',
  'CT-Lung': 'ct_airways',
  'CT-Muscle': 'ct_muscles',
  'CT-Pulmonary-Arteries': 'ct_vessels',
  'CT-Soft-Tissue': 'ct_soft_tissue',
}

/**
 * The NiiVue colormap for a hanging protocol's `displayPreset`, which is a
 * preset name or a per-modality map (`{ CT: 'CT-Bone', default: ... }`).
 */
export function displayPresetColormap(
  displaySetOptions: ReadonlyArray<Record<string, unknown>> | undefined,
  modality: unknown,
): string | undefined {
  const d = displaySetOptions?.[0]
  const preset = ((d?.options ?? d) as { displayPreset?: unknown } | undefined)
    ?.displayPreset
  const byModality = preset as Record<string, unknown> | undefined
  const name =
    typeof preset === 'string'
      ? preset
      : (byModality?.[String(modality)] ?? byModality?.default)
  return typeof name === 'string' ? NIIVUE_VR_PRESETS[name] : undefined
}

/** The preset a colormap shows as: `picked` when it is that one, else the first. */
export function shownPreset(
  colormap: string | undefined,
  picked: string | undefined,
): string | undefined {
  if (picked && NIIVUE_VR_PRESETS[picked] === colormap) return picked
  return Object.keys(NIIVUE_VR_PRESETS).find(
    (name) => NIIVUE_VR_PRESETS[name] === colormap,
  )
}

export interface PresetDisplay {
  hdr: NVImage['hdr']
  colormap?: string
  calMin: number
  calMax: number
}

/**
 * Show CT preset `name` on the base, or, when it is `shown`, bring back
 * `prior`, the display before any preset (gray at the robust range when it was
 * hung with one). Returns the display the next call takes as `prior`.
 */
export function togglePreset(
  nv: Pick<NiiVue, 'volumes' | 'setVolume'>,
  name: string,
  shown: string | undefined,
  prior: PresetDisplay | undefined,
): PresetDisplay | undefined {
  const vol = nv.volumes[0]
  if (!vol) return undefined
  const kept = prior?.hdr === vol.hdr ? prior : undefined
  const { hdr, colormap, calMin, calMax } = vol
  if (name === shown) {
    void nv.setVolume(
      0,
      kept
        ? { colormap: kept.colormap, calMin: kept.calMin, calMax: kept.calMax }
        : { colormap: 'gray', calMin: Number.NaN, calMax: Number.NaN },
    )
    return undefined
  }
  // A CT colormap carries its own Hounsfield window.
  void nv.setVolume(0, { colormap: NIIVUE_VR_PRESETS[name] })
  return shown ? kept : { hdr, colormap, calMin, calMax }
}

// OHIF's VTK lighting sliders (0-1) on the 3D Cinematic renderer's terms.
// volumetricDiffuse shades only normal-free samples; surfaces keep full N.L.
export const CINEMATIC_LIGHTING = {
  ambient: 'ambient',
  diffuse: 'volumetricDiffuse',
  specular: 'specular',
} as const
