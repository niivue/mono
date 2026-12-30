import { log } from '@/logger'
import type NiiVue from '@/NVControlBase'
import type { NVDocumentVolume } from '@/NVDocument'
import { bareName, bareUrl, safeErrorMessage } from '@/NVLoader'
import type {
  NVImage,
  VolumeFrameSource,
  VolumeSourceDescriptor,
} from '@/NVTypes'
import type { NVSlideAttribution } from '@/slide/NVSlide'
import type { SlideTileSource } from '@/slide/slideSource'
import type { ChunkedVolumeSource } from '@/volume/ChunkedVolumeSource'
import { markVolumeDataChanged } from '@/volume/dataVersion'
import { NVChunkedVolume } from '@/volume/NVChunkedVolume'
import { normalizeSpatialUnit } from '@/volume/utils'

/**
 * Reopens a saved {@link VolumeSourceDescriptor} for `loadDocument`. `streamed`
 * asks for a `ChunkedVolumeSource` (the document holds no voxels), otherwise a
 * `VolumeFrameSource` for a volume whose shown frame is embedded; `slide` asks
 * for the slide plane's `SlideTileSource` (`resolveSlideSource` in
 * `@niivue/nv-ext-tile/open` opens its own), with the `attribution` it was saved
 * with (untrusted, as the document holds it). The host adds its credentials here.
 * Return null when the source is unavailable; a superseded restore (`signal`
 * aborted) disposes what it was handed.
 */
export type DocumentSourceResolver = (
  descriptor: VolumeSourceDescriptor,
  context: {
    signal: AbortSignal
    streamed: boolean
    slide?: boolean
    attribution?: NVSlideAttribution
  },
) =>
  | Promise<DocumentSource | null | undefined>
  | DocumentSource
  | null
  | undefined

type DocumentSource = ChunkedVolumeSource | VolumeFrameSource | SlideTileSource

/** Saved lazy-time state of one volume. */
export type NVDocumentSource = {
  descriptor: VolumeSourceDescriptor
  /** The time point shown. */
  frame: number
  /** Volumes with the same number switch frames together. */
  group?: number
}

/**
 * Words of a param name (split at `-`, `_`, `.` and camelCase) that mark a
 * credential; `keyframe` and `design` are whole words of their own and stay.
 */
const CREDENTIAL_WORDS = new Set([
  'token',
  'tokens',
  'secret',
  'signature',
  'sig',
  'credential',
  'credentials',
  'password',
  'passwd',
  'auth',
  'authorization',
  'apikey',
  'accesskey',
  'session',
  'key',
  'jwt',
  'pwd',
  'pass',
  'bearer',
  'cookie',
  'header',
  'hdnts',
  'policy',
  'jsessionid',
  'googleaccessid',
])

/** Whether a param name looks like it carries a credential. */
export function isCredentialParam(name: string): boolean {
  if (/^x-(amz|goog)-/i.test(name)) return true
  const words = name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
  return (
    CREDENTIAL_WORDS.has(name.toLowerCase()) ||
    words.some((w) => CREDENTIAL_WORDS.has(w))
  )
}

/** A descriptor safe to save: bare URL, primitive non-credential params. */
export function savedDescriptor(
  d: VolumeSourceDescriptor,
): VolumeSourceDescriptor {
  const out: VolumeSourceDescriptor = { kind: d.kind, url: bareUrl(d.url) }
  const params = Object.entries(d.params ?? {}).filter(
    ([k, v]) =>
      !isCredentialParam(k) &&
      // A URL-valued param (protocol-relative too) may itself be signed.
      !(typeof v === 'string' && /:\/\/|^\s*(\/\/|bearer\s)/i.test(v)) &&
      (v === null || ['string', 'number', 'boolean'].includes(typeof v)),
  )
  if (params.length) out.params = Object.fromEntries(params)
  if (typeof d.revision === 'string') out.revision = d.revision
  return out
}

/**
 * The document `source` entry of `v`, one of the saved `volumes`. Frame groups
 * are runtime objects, so a shared one is saved as its first member's index.
 */
export function documentSource(
  v: NVImage,
  volumes: readonly NVImage[],
): NVDocumentSource | undefined {
  const fs = v.frameSource
  if (!fs?.descriptor) return undefined
  const source: NVDocumentSource = {
    descriptor: savedDescriptor({
      ...fs.descriptor,
      revision: fs.descriptor.revision ?? fs.revision,
    }),
    frame: fs.frame,
  }
  const members = volumes.filter(
    (w) => w.frameSource?.descriptor && w.frameSource.group === fs.group,
  )
  if (members.length > 1) source.group = volumes.indexOf(members[0])
  return source
}

/**
 * A document `source` entry checked before the scene is cleared: a malformed
 * one is dropped (warned), a non-numeric frame becomes 0 (warned).
 */
export function checkedSource(
  s: unknown,
  name: string,
): NVDocumentSource | undefined {
  const d = (s as { descriptor?: { kind?: unknown; url?: unknown } } | null)
    ?.descriptor
  if (typeof d?.kind !== 'string' || typeof d.url !== 'string') {
    log.warn(`loadDocument: "${name}" has a malformed source; ignored`)
    return undefined
  }
  const src = s as NVDocumentSource
  if (!Number.isFinite(src.frame)) {
    log.warn(`loadDocument: "${name}" has no usable frame; showing frame 0`)
    return { ...src, frame: 0 }
  }
  return src
}

/** State one `loadDocument` shares across its source restores. */
export interface SourceRestore {
  resolve?: DocumentSourceResolver
  signal: AbortSignal
  groups: Map<number, object>
  /** Opened sources no viewer volume holds yet, by source or prepared volume. */
  pending: Map<object, DocumentSource>
}

async function open(
  restore: SourceRestore,
  descriptor: VolumeSourceDescriptor,
  streamed: boolean,
  name: string,
  plane: { slide: boolean; attribution?: NVSlideAttribution } = {
    slide: false,
  },
): Promise<{ src: DocumentSource | null; hasError: boolean; error?: unknown }> {
  if (!restore.resolve) return { src: null, hasError: false }
  const { signal } = restore
  try {
    const opening = Promise.resolve(
      restore.resolve(descriptor, { signal, streamed, ...plane }),
    )
    // A resolver that ignores the signal cannot hold a superseded load, even
    // one that aborted it synchronously.
    const aborted = new Promise<null>((r) =>
      signal.aborted
        ? r(null)
        : signal.addEventListener('abort', () => r(null), { once: true }),
    )
    const src = await Promise.race([opening, aborted])
    if (signal.aborted) {
      // Whatever it opens late is ours to release.
      void opening.then(dispose, () => {})
      return { src: null, hasError: false }
    }
    return { src: src ?? null, hasError: false }
  } catch (error) {
    if (!signal.aborted) {
      log.warn(
        `loadDocument: source of "${name}" unavailable`,
        safeErrorMessage(error, descriptor.url),
      )
      return { src: null, hasError: true, error }
    }
    return { src: null, hasError: false }
  }
}

export function dispose(src: DocumentSource | null | undefined): void {
  if (src && 'dispose' in src) src.dispose?.()
}

/** Display fields of a saved volume that setVolume restores on a streamed one. */
const DISPLAY_FIELDS = [
  'colormapNegative',
  'isColormapInverted',
  'isNearestInterpolation',
  'atlasOutline',
  'isColormapAlphaKept',
  'hiddenLabels',
  'selectedLabels',
  'visible',
  'calMinNeg',
  'calMaxNeg',
  'colormapType',
  'modulateAlpha',
  'modulationImage',
  'isColorbarVisible',
  'isLegendVisible',
] as const

function warnRevision(name: string, saved?: string, now?: string): boolean {
  const moved = !!saved && !!now && saved !== now
  if (moved)
    log.warn(
      `loadDocument: source of "${name}" changed since it was saved (revision ${saved} -> ${now})`,
    )
  return moved
}

function groupOf(restore: SourceRestore, s: NVDocumentSource): object {
  if (s.group === undefined) return {}
  let g = restore.groups.get(s.group)
  if (!g) {
    g = {}
    restore.groups.set(s.group, g)
  }
  return g
}

/**
 * Reattach the lazy time of a restored volume whose shown frame was embedded.
 * Without a source (no resolver, offline, null) it stays a static volume
 * showing the embedded frame. When the source's revision moved, the shown
 * frame is fetched again (the embedded one may be stale); if that fails the
 * embedded frame stays.
 */
export async function attachFrameSource(
  vol: NVImage,
  s: NVDocumentSource,
  restore: SourceRestore,
): Promise<void> {
  const name = bareName(vol)
  const { src } = await open(restore, s.descriptor, false, name)
  if (!src) return
  if (!('load' in src)) {
    log.warn(`loadDocument: source of "${name}" is not a frame source`)
    dispose(src)
    return
  }
  restore.pending.set(vol, src)
  const frame = Math.min(Math.max(0, s.frame), Math.max(1, src.count) - 1)
  if (warnRevision(name, s.descriptor.revision, src.revision) && vol.img) {
    try {
      vol.img.set(await src.load(frame, restore.signal))
      markVolumeDataChanged(vol)
    } catch (err) {
      if (!restore.signal.aborted)
        log.warn(
          `loadDocument: "${name}" keeps its saved frame`,
          safeErrorMessage(err, s.descriptor.url),
        )
    }
  }
  if (restore.signal.aborted) return
  const group = groupOf(restore, s)
  vol.frameSource = {
    frame,
    get count() {
      return src.count
    },
    group,
    load: (t, signal) => src.load(t, signal),
    ...(src.cancel && { cancel: () => src.cancel?.() }),
    descriptor: s.descriptor,
    get revision() {
      return src.revision
    },
  }
}

/**
 * Reopen a streamed volume's source (no voxels in the document) through the
 * resolver. Without one it is skipped with a warning: null.
 */
export async function openStreamedSource(
  v: NVDocumentVolume & { source: NVDocumentSource },
  restore: SourceRestore,
  onError?: (err: unknown) => void,
): Promise<ChunkedVolumeSource | null> {
  const name = bareName({ name: v.name, url: v.source.descriptor.url })
  const { src, hasError, error } = await open(
    restore,
    v.source.descriptor,
    true,
    name,
  )
  if (!src || !('fetchChunk' in src)) {
    dispose(src)
    if (!restore.signal.aborted) {
      log.warn(
        `loadDocument: streamed volume "${name}" not restored: no source`,
      )
      onError?.(
        hasError
          ? error
          : new Error(`streamed volume "${name}" not restored: no source`),
      )
    }
    return null
  }
  restore.pending.set(src, src)
  warnRevision(name, v.source.descriptor.revision, src.revision)
  return src
}

/**
 * Show a streamed volume from its {@link openStreamedSource} source, with its
 * saved frame and display state. Returns the added volume, or null. The volume
 * takes the id `reservation` holds for it.
 */
export async function restoreStreamedVolume(
  nv: NiiVue,
  v: NVDocumentVolume & { source: NVDocumentSource },
  src: ChunkedVolumeSource,
  restore: SourceRestore,
  reservation: Pick<NVImage, 'chunkSource'>,
  onError?: (err: unknown) => void,
): Promise<NVImage | null> {
  const name = bareName({ name: v.name, url: v.source.descriptor.url })
  let chunked: NVChunkedVolume
  try {
    chunked = new NVChunkedVolume(nv, src, {
      name: v.name,
      id: v.id,
      colormap: v.colormap,
      calMin: v.calMin,
      calMax: v.calMax,
      opacity: v.opacity,
      isTransparentBelowCalMin: v.isTransparentBelowCalMin,
      frame: v.source.frame,
      frameGroup: groupOf(restore, v.source),
      // The descriptor with the source's current revision, for the next save.
      descriptor: { ...v.source.descriptor, revision: src.revision },
    })
    chunked.volume.isOrientationUnknown = v.isOrientationUnknown
    normalizeSpatialUnit(chunked.volume, v.spatialUnit) // it may have adopted one
    reservation.chunkSource = chunked.volume.chunkSource
    await chunked.init()
  } catch (err) {
    // One volume that cannot open must not cost the document the rest.
    src.dispose?.()
    if (!restore.signal.aborted) {
      log.warn(
        `loadDocument: streamed volume "${name}" not restored`,
        safeErrorMessage(err, v.source.descriptor.url),
      )
      onError?.(err)
    }
    return null
  }
  // By source: a newer load may reuse the id.
  const vol =
    nv.volumes.find((x) => x.chunkSource === chunked.volume.chunkSource) ?? null
  // Superseded, or removed while it loaded: nothing holds the source now.
  if (restore.signal.aborted || !vol) {
    chunked.dispose()
    if (vol) await nv.removeVolume(nv.volumes.indexOf(vol))
    src.dispose?.()
    return null
  }
  chunked._isDocumentOwned = true
  const display: Record<string, unknown> = {}
  for (const key of DISPLAY_FIELDS)
    if (v[key] !== undefined) display[key] = v[key]
  if (Object.keys(display).length)
    await nv.setVolume(nv.volumes.indexOf(vol), display)
  return vol
}

/**
 * Reopen a slide plane's saved source through the resolver; null (warned)
 * when unavailable or not a slide source.
 */
export async function openSlideSource(
  restore: SourceRestore,
  descriptor: VolumeSourceDescriptor,
  attribution?: NVSlideAttribution,
  onError?: (err: unknown) => void,
): Promise<SlideTileSource | null> {
  // Untrusted document data, handed to host code.
  if (
    typeof descriptor.kind !== 'string' ||
    typeof descriptor.url !== 'string'
  ) {
    const message = 'slide plane has a malformed source; ignored'
    log.warn(`loadDocument: ${message}`)
    onError?.(new Error(message))
    return null
  }
  const cleanUrl = bareUrl(descriptor.url)
  const { src, hasError, error } = await open(
    restore,
    descriptor,
    false,
    cleanUrl,
    {
      slide: true,
      attribution,
    },
  )
  if (src && 'fetchTileBytes' in src) return src
  dispose(src)
  if (!restore.signal.aborted) {
    log.warn(`loadDocument: slide source ${cleanUrl} unavailable`)
    onError?.(
      hasError ? error : new Error(`slide source ${cleanUrl} unavailable`),
    )
  }
  return null
}
