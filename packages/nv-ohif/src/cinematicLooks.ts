import type {
  CinematicPresetScan,
  ColorMap,
  default as NiiVue,
  NVImage,
} from '@niivue/niivue'
import {
  buildCinematicDefaultPreset,
  buildCinematicExtractedT1Preset,
  CINEMATIC_CT_PRESETS,
  VOLUME_RENDER_MODE,
} from '@niivue/niivue'
import { showsOverlayPlane } from './overlayPlanes'
import { NIIVUE_VR_PRESETS } from './vrPresets'

// The looks of NiiVue's cinematic demo (examples/cinematic) for OHIF's 3D
// Cinematic, from core's preset tables. Each is `volumeCinematic.colormap`,
// never volume 0's colormap: that one, its window and the panes linked to it
// belong to the 2D slices.

// Registered under these names (a look's colormap, as panes and tests see it).
const CT_LOOKS = {
  niivue_cine_skin_bone: CINEMATIC_CT_PRESETS.cr_skin_bone,
  niivue_cine_bone: CINEMATIC_CT_PRESETS.cr_bone,
  niivue_cine_ct_labels: CINEMATIC_CT_PRESETS.cr_ct_mod,
}

type Scan = CinematicPresetScan

/** Greyscale over the scan's robust range: MR intensities have no unit. */
const greyscaleLook = (vol: Scan): ColorMap => ({
  ...buildCinematicDefaultPreset(vol),
  labelBlend: 0.7,
})

/**
 * Flesh-toned grey and white matter, placed by the histogram's three classes
 * (CSF, grey, white). Only for a brain-extracted T1: scalp and skull would
 * join the classes.
 */
export const extractedT1Look = (vol: Scan): ColorMap =>
  vol.img ? buildCinematicExtractedT1Preset(vol) : greyscaleLook(vol)

// Per scan: the colormap each fit registered (a paint stroke must not refit).
const fits = new WeakMap<NVImage['hdr'], Map<string, string>>()

/**
 * Register `fit` of the pane's scan. The registry is shared by every pane, so
 * the name holds the stops: another scan's fit cannot replace this one.
 */
function fitName(nv: NiiVue, key: string, fit: (v: Scan) => ColorMap): string {
  const vol = nv.volumes[0]
  if (!vol) return ''
  const named = fits.get(vol.hdr) ?? new Map<string, string>()
  fits.set(vol.hdr, named)
  let name = named.get(key)
  if (!name) {
    const cmap = fit(vol)
    name = `niivue_cine_${key}_${[cmap.min, cmap.max, ...(cmap.I ?? [])].join('_')}`
    if (!nv.hasColormap(name)) nv.addColormap(name, cmap)
    named.set(key, name)
  }
  return name
}

interface CinematicLook {
  label: string
  title?: string
  labelMode: 'unlabeled' | 'only' | 'none'
  /** The colormap name, registered; '' is volume 0's. */
  colormap: (nv: NiiVue) => string
}

const ctLook = (name: keyof typeof CT_LOOKS) => (nv: NiiVue) => {
  // Registering it again would restart the render in every pane showing it.
  if (!nv.hasColormap(name)) nv.addColormap(name, CT_LOOKS[name])
  return name
}
const greyscale = (nv: NiiVue) => fitName(nv, 'grey', greyscaleLook)

/** A pane's looks; the first is the default. Other modalities keep their colormap. */
export function cinematicLooks(
  modality: unknown,
  hasLabels: boolean,
): CinematicLook[] {
  const labelled =
    modality === 'CT'
      ? ctLook('niivue_cine_ct_labels')
      : modality === 'MR'
        ? greyscale
        : () => ''
  const title = 'Hidden SEG segments are cut out'
  const labels: CinematicLook[] = [
    {
      label: 'Labels + unlabeled',
      title,
      labelMode: 'unlabeled',
      colormap: labelled,
    },
    { label: 'Labels only', labelMode: 'only', colormap: labelled },
  ]
  const plain = (
    label: string,
    colormap: CinematicLook['colormap'],
    hint?: string,
  ): CinematicLook => ({ label, title: hint, labelMode: 'none', colormap })
  return [
    ...(hasLabels ? labels : []),
    ...(modality === 'CT'
      ? [
          plain('Skin + bone', ctLook('niivue_cine_skin_bone')),
          plain('Bone', ctLook('niivue_cine_bone')),
        ]
      : modality === 'MR'
        ? [
            plain('Greyscale', greyscale),
            plain(
              'Extracted T1 brain',
              (nv) => fitName(nv, 't1', extractedT1Look),
              'For a T1 with the scalp and skull removed',
            ),
          ]
        : []),
  ]
}

/** The pane's drawing holds segments, not a DICOM overlay plane's graphics. */
export const hasSegments = (nv: NiiVue): boolean =>
  !!nv.drawingVolume && !showsOverlayPlane(nv)

/**
 * The look `pick` names (a look's label or a CT preset), or the default when
 * it names none of this pane's.
 */
export function pickedLook(
  modality: unknown,
  hasLabels: boolean,
  pick: string | undefined,
): CinematicLook | undefined {
  const looks = cinematicLooks(modality, hasLabels)
  const preset = modality === 'CT' && pick ? NIIVUE_VR_PRESETS[pick] : undefined
  return preset
    ? {
        label: pick ?? '',
        labelMode: hasLabels ? 'unlabeled' : 'none',
        colormap: () => preset,
      }
    : (looks.find((look) => look.label === pick) ?? looks[0])
}

/** Show `pick` on a pane in 3D Cinematic; elsewhere nothing reads it. */
export function applyCinematicLook(
  nv: NiiVue,
  modality: unknown,
  pick: string | undefined,
): void {
  if (
    nv.volumeRenderMode !== (VOLUME_RENDER_MODE.CINEMATIC as number) ||
    !nv.volumes[0]
  )
    return
  const look = pickedLook(modality, hasSegments(nv), pick)
  const colormap = look?.colormap(nv) ?? ''
  const labelMode = look?.labelMode ?? 'none'
  // Skip redundant change events and redraws.
  const now = nv.volumeCinematic
  if (now.colormap !== colormap || now.labelMode !== labelMode)
    nv.volumeCinematic = { colormap, labelMode }
}
