import {
  type DicomJsonSlide,
  indexDicomWsiMetadata,
} from '@niivue/nv-ext-tile/dicom'
import { seriesUrlFromImageId } from './dicomWadoRs'
import { authHeaders } from './niivueRegistry'
import type { OhifDisplaySet, OhifServicesManager } from './ohif-types'

/** The one slide an SM display set shows and its WADO-RS series URL, or a note saying why there is none. */
export function wsiSeriesSlide(
  ds: OhifDisplaySet,
): { slide: DicomJsonSlide; seriesUrl: string } | { note: string } {
  // TILED_FULL and TILED_SPARSE alike: the index places each frame.
  const instances = ds.instances ?? []
  const { slides, skipped } = indexDicomWsiMetadata(instances)
  // The first id naming a series: a skipped side image may come first.
  const seriesUrl =
    [...instances.map((i) => i.imageId), ...(ds.imageIds ?? [])]
      .filter((id): id is string => typeof id === 'string')
      .map(seriesUrlFromImageId)
      .find((url) => url !== null) ?? null
  const slide = slides[0]
  if (!slide) {
    const why = skipped[0]?.message
    return {
      note: why
        ? `This slide cannot be displayed: ${why}.`
        : 'This slide has no tiled (VOLUME) pyramid levels to display.',
    }
  }
  if (!seriesUrl)
    return { note: "This slide's imageIds do not name a WADO-RS series." }
  // The index makes each optical path and focal plane its own slide; showing
  // the first alone would pass for the whole series.
  if (slides.length > 1) {
    const paths = new Set(slides.map((s) => s.opticalPath)).size
    const planes = new Set(slides.map((s) => s.focalPlane)).size
    return {
      note:
        paths > 1 || planes > 1
          ? `This slide has ${paths} optical paths and ${planes} focal planes; they could not be separated for display.`
          : `This series holds ${slides.length} slides; a series with more than one cannot be shown yet.`,
    }
  }
  return { slide, seriesUrl }
}

/**
 * A series' instances, split by optical path and focal plane when each has its
 * own, so that each is a display set (and its SR references that path). Side
 * images (label, overview) go with the parts of the optical paths they name,
 * or with every part when they name none of them. Parts sharing an instance, or a
 * level the index skipped (its path is unknown, and SR could cite it), keep the
 * series whole, which wsiSeriesSlide refuses.
 */
export function splitWsiInstances(
  instances: ReadonlyArray<Record<string, unknown>>,
): { instances: ReadonlyArray<Record<string, unknown>>; name?: string }[] {
  if (!instances.length) return []
  if (instances.length === 1) return [{ instances }]
  const { slides } = indexDicomWsiMetadata(instances)
  const ids = slides.map((s) => new Set(s.instances.map((i) => i.id)))
  const all = new Set(ids.flatMap((s) => [...s]))
  const total = ids.reduce((n, s) => n + s.size, 0)
  const name = (s: DicomJsonSlide) =>
    `path ${s.opticalPath}${s.focalPlane ? `, plane ${s.focalPlane}` : ''}`
  const names = new Set(slides.map(name))
  const isLevelSkipped = instances.some(
    (i) =>
      !all.has(i.SOPInstanceUID as string) &&
      String(i.ImageType).includes('VOLUME'),
  )
  if (
    slides.length < 2 ||
    all.size !== total ||
    names.size !== slides.length ||
    isLevelSkipped
  )
    return [{ instances }]
  const partPaths = new Set(slides.map((s) => s.opticalPath))
  // A side image goes with the parts of the paths it names, else with every part.
  const sidePaths = (inst: Record<string, unknown>) => {
    const named = (
      (inst.OpticalPathSequence as { OpticalPathIdentifier?: unknown }[]) ?? []
    )
      .map((p) => String(p?.OpticalPathIdentifier ?? ''))
      .filter((p) => partPaths.has(p))
    return named.length ? new Set(named) : partPaths
  }
  return slides
    .map((s, i) => ({
      name: name(s),
      instances: instances.filter((inst) => {
        const id = inst.SOPInstanceUID as string
        if (ids[i]?.has(id)) return true
        return !all.has(id) && sidePaths(inst).has(s.opticalPath)
      }),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }))
}

interface BulkDataSource {
  retrieve?: {
    bulkDataURI?: (options: {
      StudyInstanceUID?: string
      BulkDataURI: string
    }) => Promise<ArrayBuffer | undefined>
  }
}

/**
 * DicomWebWsiSource's `retrieveBulkData` backed by the OHIF data source, so the
 * host's auth and client config apply; undefined when the data source has no
 * `retrieve.bulkDataURI`. OHIF takes no AbortSignal or byte cap: an abort
 * rejects at once but the download runs on, and the 64 MB cap applies after it.
 * DicomWebWsiSource calls it only for URLs on the series' origin, so the
 * host's auth never reaches another server. With `singlepart`
 * including `bulkdata`, OHIF resolves undefined and the source fetches itself.
 */
export function wsiRetrieveBulkData(
  dataSource: unknown,
  StudyInstanceUID: string | undefined,
):
  | ((url: string, signal?: AbortSignal) => Promise<ArrayBuffer | undefined>)
  | undefined {
  const retrieve = (dataSource as BulkDataSource | undefined)?.retrieve
  const bulkDataURI = retrieve?.bulkDataURI
  if (typeof bulkDataURI !== 'function') return undefined
  return async (BulkDataURI, signal) => {
    signal?.throwIfAborted()
    return new Promise((resolve, reject) => {
      const onAbort = () => reject(signal?.reason)
      signal?.addEventListener('abort', onAbort, { once: true })
      bulkDataURI
        .call(retrieve, { StudyInstanceUID, BulkDataURI })
        .then(resolve, reject)
        .finally(() => signal?.removeEventListener('abort', onAbort))
    })
  }
}

/** DicomWebWsiSource's `fetch` adding OHIF's Authorization header, read per request so a refreshed token is used. */
export const wsiFetch =
  (servicesManager: OhifServicesManager | undefined) =>
  (url: string, init?: RequestInit): Promise<Response> =>
    fetch(url, {
      ...init,
      headers: { ...init?.headers, ...authHeaders(servicesManager) },
    })
