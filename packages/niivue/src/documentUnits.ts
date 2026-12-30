import { fillModeFor, type SettingsFillPolicy } from '@/documentSettings'
import {
  ANNOTATION_DEFAULTS,
  UI_DEFAULTS,
  VOLUME_DEFAULTS,
} from '@/NVConstants'
import type { NVDocumentData } from '@/NVDocument'
import type { VectorAnnotation } from '@/NVTypes'

/** `value`, which holds only lengths, with each number scaled. */
function scaleLengths<T>(value: T, s: number): T {
  if (typeof value === 'number') return (value * s) as T
  if (Array.isArray(value)) return value.map((v) => scaleLengths(v, s)) as T
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [k, scaleLengths(v, s)]),
  ) as T
}

export function scaleAnnotation(
  a: VectorAnnotation,
  s: number,
): VectorAnnotation {
  const { slicePosition, anchorMM, polygons, shape, stats } = a
  const out = {
    ...a,
    ...scaleLengths({ slicePosition, anchorMM, polygons, shape }, s),
  }
  if (stats) {
    const { area, length, shortLength } = stats
    out.stats = {
      ...stats,
      area: area * s * s,
      ...scaleLengths({ length, shortLength }, s),
    }
  }
  return out
}

/**
 * Restate in mm the world positions of a document from before v12, which are in
 * its scene's unit, `mm` long. Its volumes and meshes are converted as they
 * load; fractions, zoom, directions and pixel coordinates have no unit.
 */
export function scaleDocumentWorld(
  doc: NVDocumentData,
  mm: number,
  fill?: SettingsFillPolicy,
): void {
  if (mm === 1) return
  const pan = doc.scene?.pan2Dxyzmm
  if (doc.scene && pan)
    doc.scene.pan2Dxyzmm = [pan[0] * mm, pan[1] * mm, pan[2] * mm, pan[3]]
  if (Array.isArray(doc.annotations))
    doc.annotations = doc.annotations
      .filter((a) => a && typeof a === 'object')
      .map((a) => scaleAnnotation(a, mm))
  // A size left out was the default, in the old unit, unless the caller keeps
  // the current one.
  const isDefault = (group: string, key: string) =>
    fillModeFor(group, key, fill) === 'default'
  const brush = doc.annotationConfig?.brushRadius
  if (brush !== undefined || isDefault('annotation', 'brushRadius'))
    doc.annotationConfig = {
      ...doc.annotationConfig,
      brushRadius: (brush ?? ANNOTATION_DEFAULTS.brushRadius) * mm,
    }
  const gap = doc.ui?.crosshairGap
  if (gap !== undefined || isDefault('ui', 'crosshairGap'))
    doc.ui = { ...doc.ui, crosshairGap: (gap ?? UI_DEFAULTS.crosshairGap) * mm }
  if (doc.volume?.cinematic || isDefault('volume', 'cinematic')) {
    const cinematic = { ...VOLUME_DEFAULTS.cinematic, ...doc.volume?.cinematic }
    cinematic.aoRadiusMM *= mm
    doc.volume = { ...doc.volume, cinematic }
  }
  if (doc.layout?.mosaicString)
    doc.layout.mosaicString = doc.layout.mosaicString.replace(
      /[^\s;]+/g,
      (token) => (Number(token) ? String(Number(token) * mm) : token),
    )
  if (doc.layout?.customLayout)
    doc.layout.customLayout = doc.layout.customLayout.map((t) =>
      t.sliceMM === undefined ? t : { ...t, sliceMM: t.sliceMM * mm },
    )
  if (doc.mesh?.thicknessOn2D !== undefined) doc.mesh.thicknessOn2D *= mm
  if (doc.slidePlane?.pixelToWorld)
    doc.slidePlane.pixelToWorld = doc.slidePlane.pixelToWorld.map((v, i) =>
      i % 4 < 3 ? v * mm : v,
    )
}
