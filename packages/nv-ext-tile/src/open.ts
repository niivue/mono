// One opener for every slide format this package reads. Each format's module
// is imported only when a slide of that format is opened, so this entry
// costs a DICOM-only page no TIFF or Zarr payload.
import type { Pool } from '@niivue/geotiff-rs'
import {
  type DocumentSourceResolver,
  ManifestRangeSource,
  type NVSlideAttribution,
  type NVSlideManifest,
  type SlideFetch,
  type SlideTileSource,
} from '@niivue/niivue'
import { cleanAttribution } from './attribution'
import type { CziCall } from './czi'
import type { SlideIndex, SlideIndexSlide } from './dicomIndex'
import type { DicomJsonSlide } from './dicomJson'
import { filePath, mrxsFolder } from './fileTiles'
import {
  anySignal,
  originFetch,
  plainFetch,
  readJson,
  slideFetch,
} from './rangeFetch'
import type { TiffSlideOptions } from './tiff'

export type { FitsSlideSource } from './fits'

export type SlideKind =
  | 'tiff'
  | 'dicom'
  /** TIFF magic with DICM at 128: indexed as DICOM and listed as a TIFF too. */
  | 'dicom-tiff'
  | 'zarr'
  | 'dzi'
  /** A IIIF Image API service (its info.json). */
  | 'iiif'
  /** A IIIF Presentation manifest or collection. */
  | 'iiif-manifest'
  /** A hosted `dicom-wsi-range-v1` (or any byte-range) manifest. */
  | 'manifest'
  /** A DICOMweb series (`.../studies/{uid}/series/{uid}`), read by WADO-RS. */
  | 'dicomweb'
  /** `precomputed://<url>`: a Neuroglancer Precomputed image, z slices as planes. */
  | 'precomputed'
  /** A FITS file: each of its images is a slide. */
  | 'fits'
  /** An Olympus cellSens slide: a .vsi file and its folder of tiles. */
  | 'vsi'
  /** A 3DHISTECH MIRAX slide: a .mrxs file and its folder. */
  | 'mrxs'
  /** A Zeiss CZI slide file: each of its scenes is a slide. */
  | 'czi'

export interface OpenSlideOptions {
  /** Reads and the sniff probe (auth headers, signed URLs), but not files a IIIF document, manifest or DICOMweb series names on another origin. */
  fetch?: SlideFetch
  signal?: AbortSignal
  /** geotiff decoder pool for TIFF; borrowed, never terminated here. */
  pool?: Pool
  /** Manifest URLs resolve against this instead of the manifest's own URL. */
  baseUrl?: string
  attribution?: NVSlideAttribution
  /** DICOM folders: files indexed so far. */
  onProgress?: (done: number, total: number) => void
  /** TIFF only, e.g. `placement`, `z`, `t`. */
  tiff?: Omit<TiffSlideOptions, 'pool' | 'attribution'>
}

/** One slide the input holds; `open` makes its source (the caller owns it). */
export interface SlideCandidate {
  kind: SlideKind
  label: string
  /** Local DICOM: the indexed slide it opens (levels, frames, transfer syntax). */
  slide?: SlideIndexSlide
  /** A photo of the slide's label, which can name the patient: show it only when picked. */
  isLabel?: boolean
  /** A member of a IIIF collection: what it holds. Set, `open` rejects. */
  list?(signal?: AbortSignal): Promise<SlideCandidate[]>
  open(signal?: AbortSignal): Promise<SlideTileSource>
}

export interface OpenedSlides {
  kind: SlideKind
  /** Every slide found, in input order; never chosen among here. */
  candidates: SlideCandidate[]
  /** Local DICOM: the index, with skipped files and associated images (read them against the input files). */
  index?: SlideIndex
  /** IIIF, DICOMweb, FITS, VSI, MRXS and CZI: what the document, series or file holds that cannot be opened. */
  skipped?: { label: string; reason: string }[]
}

/** What `openUrl` takes besides the caller's options. */
interface UrlOptions extends OpenSlideOptions {
  /** The JSON document at the URL, when already read. */
  doc?: unknown
  foreign?: boolean
  /** DICOMweb: the slide to open, or its `slideKey` from a saved document. FITS: the image's HDU number. */
  slide?: DicomJsonSlide | string
}

/** `VolumeSourceDescriptor.kind` of the slides `openSlide` opens. */
export const SLIDE_SOURCE_KIND = 'nv-ext-tile/slide'

const URL_KINDS: readonly string[] = [
  'tiff',
  'dicom-tiff',
  'zarr',
  'dzi',
  'iiif',
  'manifest',
  'dicomweb',
  'precomputed',
  'fits',
]

// `extra` holds what the reopen cannot recover from the saved manifest: `local`
// (a file the default resolver cannot reopen; the name lets a host offer it
// again), a non-default TIFF `placement`, a manifest's custom `baseUrl` (as
// its path; see `basePath`), `slide` (which of a DICOMweb series' slides or a FITS file's images), and
// `foreign` (an image that an IIIF manifest on another origin named, so the
// host's fetch is not for it).
function described<T extends SlideTileSource>(
  src: T,
  url: string,
  format: SlideKind,
  extra: {
    local?: true
    placement?: false
    baseUrl?: string
    foreign?: true
    slide?: string
  } = {},
): T {
  src.descriptor = {
    kind: SLIDE_SOURCE_KIND,
    url,
    params: { format, ...extra },
  }
  return src
}

/**
 * A `loadDocument` `resolveSource` that reopens slides `openSlide` opened by
 * URL, reading through `options` (the host's fetch and credentials). Anything
 * else, local files included, resolves null; compose it with the host's own.
 */
export function resolveSlideSource(
  options: OpenSlideOptions = {},
): DocumentSourceResolver {
  return (d, { signal, slide, attribution }) => {
    const format = d.params?.format
    if (
      !slide ||
      d.kind !== SLIDE_SOURCE_KIND ||
      d.params?.local ||
      typeof format !== 'string' ||
      !URL_KINDS.includes(format)
    )
      return null
    const reopen: UrlOptions = { ...options }
    // Any value: a damaged flag must not grant the fetch.
    if (d.params?.foreign !== undefined) {
      reopen.foreign = true
      if (options.fetch) reopen.fetch = plainFetch
    }
    // The caller, or the IIIF manifest, that gave the credit is not asked again.
    reopen.attribution ??= attribution // cleaned by openUrl
    if (d.params?.placement === false)
      reopen.tiff = { ...options.tiff, placement: false }
    if (typeof d.params?.slide === 'string') reopen.slide = d.params.slide
    const base = d.params?.baseUrl
    if (typeof base === 'string') {
      // Untrusted: only a path on the manifest's origin, as saved.
      const b = parseUrl(base, d.url)
      if (b && b.origin === parseUrl(d.url)?.origin) reopen.baseUrl = b.href
    }
    return openUrl(format as SlideKind, d.url, reopen, signal)
  }
}

const isTiffMagic = (b: Uint8Array) =>
  (b[0] === 0x49 && b[1] === 0x49 && b[3] === 0) ||
  (b[0] === 0x4d && b[1] === 0x4d && b[2] === 0)
const hasDicm = (b: Uint8Array) =>
  b[128] === 0x44 && b[129] === 0x49 && b[130] === 0x43 && b[131] === 0x4d

// A TIFF whose Olympus metadata follows its header.
const isVsiMagic = (b: Uint8Array) =>
  isTiffMagic(b) && b[8] === 0x18 && b[10] === 0x49 && b[11] === 0x53

const isCziMagic = (b: Uint8Array) =>
  String.fromCharCode(...b.subarray(0, 10)) === 'ZISRAWFILE'

const isFitsMagic = (b: Uint8Array) =>
  String.fromCharCode(...b.subarray(0, 9)) === 'SIMPLE  ='
const FITS_NAME = /\.(?:fits?|fts|fz)(?:\.gz)?$/i

/** The kind of a file's first 132 bytes; null when not TIFF, VSI, CZI, DICOM or FITS. */
function kindOfBytes(b: Uint8Array): SlideKind | null {
  if (isFitsMagic(b)) return 'fits'
  if (isVsiMagic(b)) return 'vsi'
  if (isCziMagic(b)) return 'czi'
  if (isTiffMagic(b)) return hasDicm(b) ? 'dicom-tiff' : 'tiff'
  return hasDicm(b) ? 'dicom' : null
}

/** The kinds whose files list their own slides. */
const isListed = (kind: SlideKind | null | undefined) =>
  kind === 'fits' || kind === 'vsi' || kind === 'mrxs' || kind === 'czi'

const PRECOMPUTED = 'precomputed://'

const MRXS_NAME = /\.mrxs$/i

const kindOfFile = async (file: File): Promise<SlideKind | null> => {
  if (MRXS_NAME.test(file.name)) return 'mrxs' // its bytes are a JPEG photo
  const head = new Uint8Array(await file.slice(0, 132).arrayBuffer())
  // Gzip says nothing of what it holds: its name does.
  const isGzip = head[0] === 0x1f && head[1] === 0x8b
  if (isGzip && FITS_NAME.test(file.name)) return 'fits'
  if (head[0] === 0x50 && head[1] === 0x4b) {
    const { isZarrZip } = await import('./zarr/zipStore')
    if (await isZarrZip(file)) return 'zarr'
  }
  return kindOfBytes(head)
}

/**
 * What `input` is. A `precomputed://` URL is Precomputed. A URL is named by its path when it can be
 * (`/studies/{uid}/series/{uid}`, `.zarr`, `.ozx`, `.zip` or a trailing `/`, `.dzi`, TIFF and FITS suffixes, a
 * cutout service's `fits-cutout` or `format=fits`), else by a 132-byte Range probe through
 * `options.fetch` (magic bytes, else JSON or XML); JSON, and
 * any `.json`, is read whole and named by its content. A file is read by its
 * magic bytes, a `.mrxs` by its name; several files are a DICOM folder (`openSlide` still lists TIFFs
 * among them).
 */
export async function sniffSlide(
  input: string | File | readonly File[],
  options: Pick<OpenSlideOptions, 'fetch' | 'signal'> = {},
): Promise<SlideKind> {
  return (await sniff(input, options)).kind
}

/** `sniffSlide`, with the document of a URL that held JSON. */
async function sniff(
  input: string | File | readonly File[],
  options: Pick<OpenSlideOptions, 'fetch' | 'signal'>,
): Promise<{ kind: SlideKind; doc?: unknown }> {
  if (typeof input !== 'string') {
    const files: readonly File[] = input instanceof File ? [input] : input
    const first = files[0]
    if (!first) throw new Error('No files')
    if (files.length > 1) return { kind: 'dicom' }
    return { kind: (await kindOfFile(first)) ?? 'dicom' } // the index names what it skipped
  }
  if (input.startsWith(PRECOMPUTED)) return { kind: 'precomputed' }
  const { pathname: path, searchParams } = new URL(
    input,
    globalThis.location?.href,
  )
  if (/\/studies\/[\d.]+\/series\/[\d.]+\/?$/.test(path))
    return { kind: 'dicomweb' }
  // Named without a probe, which would make a cutout service compute twice.
  if (
    FITS_NAME.test(path) ||
    path.split('/').includes('fits-cutout') ||
    /^fits$/i.test(searchParams.get('format') ?? '')
  )
    return { kind: 'fits' }
  if (/\.zarr(\/|$)|\/$|\.(ozx|zip)$/i.test(path)) return { kind: 'zarr' }
  if (/\.dzi$/i.test(path)) return { kind: 'dzi' }
  if (/\.json$/i.test(path)) return sniffJson(input, options)
  if (/\.(svs|tiff?|btf|bif|scn|avs|ndpi|qptiff|ome\.tiff?)$/i.test(path))
    return { kind: 'tiff' }
  const { type, head } = await readHead(input, 132, options)
  const kind = kindOfBytes(head)
  if (kind) return { kind }
  if (/json/i.test(type) || head[0] === 0x7b) return sniffJson(input, options)
  if (/xml/i.test(type) || head[0] === 0x3c) return { kind: 'dzi' }
  throw new Error(
    `${input}: not a TIFF, DICOM, DZI, Zarr, IIIF, FITS or manifest`,
  )
}

// Read whole: what tells JSON apart may come at its end.
async function sniffJson(
  input: string,
  { fetch, signal }: Pick<OpenSlideOptions, 'fetch' | 'signal'>,
): Promise<{ kind: SlideKind; doc: unknown }> {
  const doc = await readJson(input, slideFetch(fetch), signal)
  const { iiifKind } = await import('./iiifManifest')
  const kind = iiifKind(doc)
  if (kind) return { kind, doc }
  if (Array.isArray((doc as { levels?: unknown } | null)?.levels))
    return { kind: 'manifest', doc }
  throw new Error(`${input}: JSON, but neither IIIF nor a slide manifest`)
}

/** The first `length` bytes of a URL (zeros past its end) and its Content-Type. */
async function readHead(
  input: string,
  length: number,
  options: Pick<OpenSlideOptions, 'fetch' | 'signal'>,
): Promise<{ type: string; head: Uint8Array }> {
  const response = await slideFetch(options.fetch)(input, {
    headers: { Range: `bytes=0-${length - 1}` },
    signal: options.signal,
  })
  const reader = response.body?.getReader()
  const head = new Uint8Array(length)
  let n = 0
  try {
    while (reader && n < head.length) {
      const { done, value } = await reader.read()
      if (done) break
      head.set(value.subarray(0, head.length - n), n)
      n += value.byteLength
    }
  } finally {
    await reader?.cancel()
  }
  if (!response.ok) throw new Error(`${input}: HTTP ${response.status}`)
  return { type: response.headers.get('content-type') ?? '', head }
}

// No session ID: a slide's name is saved in documents people share.
const fileName = (url: string) =>
  url
    .replace(/;jsessionid=[^/?#]*/gi, '')
    .replace(/[?#].*$/, '')
    .replace(/\/+$/, '')
    .split('/')
    .pop() || url

/**
 * The slides `input` holds: a URL (TIFF, OME-Zarr, DZI, IIIF, FITS, a DICOMweb series or a hosted manifest),
 * or local files: TIFFs, FITS, zipped OME-Zarr, DICOM-WSI, VSI, MRXS and CZI files (a folder pick or drop), mixed.
 * Lists every slide and opens none; `candidates[i].open()` makes a source for
 * `NVSlide.fromSource`. A DICOM folder or DICOMweb series lists each optical path and
 * focal plane; a folder's label, overview and thumbnail images are in `index`, never candidates.
 * A dual-personality DICOM-TIFF file is listed both ways.
 */
export async function openSlide(
  input: string | File | readonly File[],
  options: OpenSlideOptions = {},
): Promise<OpenedSlides> {
  if (typeof input === 'string') {
    const { kind, doc } = await sniff(input, options)
    // The descriptor keeps the plain URL; its format says Precomputed.
    const url = new URL(
      kind === 'precomputed' ? input.slice(PRECOMPUTED.length) : input,
      globalThis.location?.href,
    ).href
    if (kind === 'iiif-manifest')
      return { kind, ...(await listIiif(url, { ...options, doc })) }
    if (kind === 'dicomweb')
      return { kind, ...(await listSeries(url, options)) }
    if (kind === 'fits') return { kind, ...(await listFits(url, options)) }
    return {
      kind,
      candidates: [
        {
          kind,
          label: fileName(url),
          open: (s) => openUrl(kind, url, { ...options, doc }, s),
        },
      ],
    }
  }
  const given: readonly File[] = input instanceof File ? [input] : input
  // A .mrxs, or the Slidedat.ini of a slide folder given without it: the .mrxs is only a photo.
  const named = new Set(
    given.filter((f) => MRXS_NAME.test(f.name)).map(mrxsFolder),
  )
  const anchors = given.filter(
    (f) =>
      MRXS_NAME.test(f.name) ||
      (/^slidedat\.ini$/i.test(f.name) && !named.has(mrxsFolder(f))),
  )
  const folders = anchors.map(mrxsFolder)
  // The tiles of a .vsi or .mrxs slide, not slides of their own.
  const files = given.filter(
    (f) =>
      !/\.ets$/i.test(f.name) &&
      (anchors.includes(f) ||
        !(
          /\.(dat|ini)$/i.test(f.name) &&
          folders.some((folder) => filePath(f).startsWith(folder))
        )),
  )
  if (given.length && !files.length)
    throw new Error('.ets files hold only tiles: open the folder of the .vsi')
  if (!files.length) throw new Error('No files')
  const kinds = await Promise.all(
    files.map((f) => (anchors.includes(f) ? 'mrxs' : kindOfFile(f))),
  )
  options.signal?.throwIfAborted()
  // TIFFs, FITS images, VSI, MRXS and CZI slides, ranked by their file's place in the input.
  const others: { c: SlideCandidate; rank: number }[] = []
  const skipped: NonNullable<OpenedSlides['skipped']> = []
  const dicomAt: number[] = []
  const cziCall: CziCall = { reads: new Map(), parts: new Map() }
  for (const [rank, file] of files.entries()) {
    const kind = kinds[rank]
    if (isListed(kind)) {
      try {
        const listed = await (kind === 'fits'
          ? listFits(file, options)
          : listFolderSlides(kind, file, given, options, cziCall))
        others.push(...listed.candidates.map((c) => ({ c, rank })))
        skipped.push(...listed.skipped)
      } catch (err) {
        options.signal?.throwIfAborted()
        // A bad file among others must not lose them.
        if (files.length === 1) throw err
        skipped.push({ label: file.name, reason: String(err) })
      }
      options.signal?.throwIfAborted()
      continue
    }
    if (kind === 'zarr') {
      others.push({ c: zarrFileCandidate(file, options), rank })
      continue
    }
    if (kind === 'tiff' || kind === 'dicom-tiff')
      others.push({ c: tiffCandidate(file, files, options), rank })
    if (kind !== 'tiff') dicomAt.push(rank)
  }
  // A kept candidate holds `cziCall` in some engines: free every file's index.
  cziCall.reads.clear()
  cziCall.parts.clear()
  const own = kinds.find(isListed)
  const note = own ? { skipped } : {}
  const otherKind =
    (['tiff', 'zarr'] as const).find((k) =>
      others.some((o) => o.c.kind === k),
    ) ??
    others[0]?.c.kind ??
    own ??
    'dicom'
  const dicom = dicomAt.map((i) => files[i] as File)
  if (!dicom.length)
    return { kind: otherKind, candidates: others.map((o) => o.c), ...note }
  const [{ indexDicomWsiKeyed }, { DicomWsiSource }, { fileKeys, firstInput }] =
    await Promise.all([
      import('./indexDicomWsi'),
      import('./dicomWsiSource'),
      import('./dicomIndex'),
    ])
  // Keyed over the whole input (but VSI and MRXS tiles), so the caller reads associated images and
  // opens slides against the files it passed, TIFFs among them.
  const keys = fileKeys(files)
  const index = await indexDicomWsiKeyed(
    dicom,
    dicomAt.map((i) => keys[i] as string),
    {
      signal: options.signal,
      onProgress: options.onProgress,
    },
  )
  const slides = index.slides.map(
    (slide): SlideCandidate => ({
      kind: 'dicom',
      label: `${slide.container ?? slide.series} path ${slide.opticalPath} z ${slide.focalPlane}`,
      slide,
      open: async (s) => {
        anySignal(options.signal, s)?.throwIfAborted()
        return described(
          new DicomWsiSource(slide, files, {
            attribution: options.attribution,
          }),
          slide.container ?? slide.series,
          'dicom',
          { local: true },
        )
      },
    }),
  )
  // Input order: a slide ranks by its first file, ahead of that file's TIFF view.
  const at = new Map(keys.map((k, i) => [k, i]))
  const ranked = [
    ...slides.map((c, s) => ({
      c,
      rank: firstInput(index.slides[s] as SlideIndex['slides'][number], at),
    })),
    ...others,
  ].sort((a, b) => a.rank - b.rank)
  return {
    kind: slides.length || !others.length ? 'dicom' : otherKind,
    candidates: ranked.map((r) => r.c),
    index,
    ...note,
  }
}

/** The scans of a .vsi file or the slide of a .mrxs, whose tiles are among `files`, or the scenes of a .czi, which may be part of a mosaic in `files`. */
async function listFolderSlides(
  kind: 'vsi' | 'mrxs' | 'czi',
  file: File,
  files: readonly File[],
  options: OpenSlideOptions,
  cziCall: CziCall,
): Promise<Required<Pick<OpenedSlides, 'candidates' | 'skipped'>>> {
  const { slides, skipped } =
    kind === 'vsi'
      ? await (await import('./vsi')).listVsi(file, files)
      : kind === 'mrxs'
        ? await (await import('./mrxs')).listMrxs(file, files)
        : await (await import('./czi')).listCzi(file, files, cziCall)
  return {
    candidates: slides.map(({ label, isLabel, open }) => ({
      kind,
      label,
      isLabel,
      open: async (s) => {
        anySignal(options.signal, s)?.throwIfAborted()
        const source = open()
        const credit = cleanAttribution(options.attribution)
        if (credit) source.manifest.attribution = credit
        return described(source, filePath(file), kind, { local: true })
      },
    })),
    skipped,
  }
}

/** The images of a FITS file, which is opened once for all of them. */
async function listFits(
  input: string | File,
  options: OpenSlideOptions,
): Promise<Required<Pick<OpenedSlides, 'candidates' | 'skipped'>>> {
  const { openFits, openFitsImage } = await import('./fits')
  const fits = await openFits(input, options.fetch, options.signal)
  const name = typeof input === 'string' ? fileName(input) : input.name
  return {
    candidates: fits.images.map((image) => ({
      kind: 'fits',
      label:
        fits.images.length > 1
          ? `HDU ${image.hdu}${image.name && ` ${image.name}`}, ${name}`
          : name,
      open: async (s) => {
        const signal = anySignal(options.signal, s)
        const source = await openFitsImage(fits, image, name, signal)
        const credit = cleanAttribution(options.attribution)
        if (credit) source.manifest.attribution = credit
        const slide = String(image.hdu)
        return typeof input === 'string'
          ? described(source, input, 'fits', { slide })
          : described(source, input.webkitRelativePath || name, 'fits', {
              local: true,
              slide,
            })
      },
    })),
    skipped: fits.skipped.map((s) => ({ ...s, label: `${name} ${s.label}` })),
  }
}

/** A zipped Zarr store on disk (`.ozx`). */
const zarrFileCandidate = (
  file: File,
  options: OpenSlideOptions,
): SlideCandidate => ({
  kind: 'zarr',
  label: file.name,
  open: async (s) => {
    const signal = anySignal(options.signal, s)
    const [{ ZarrSlideSource }, { zipStore }] = await Promise.all([
      import('./zarr/zarrSlideSource'),
      import('./zarr/zipStore'),
    ])
    const source = await ZarrSlideSource.fromStore(zipStore(file), {
      id: file.name,
    })
    if (signal?.aborted) source.dispose()
    signal?.throwIfAborted()
    const credit = cleanAttribution(options.attribution)
    if (credit) source.manifest.attribution = credit
    return described(source, filePath(file), 'zarr', {
      local: true,
    })
  },
})

// Collections may nest, or name each other.
const MAX_NESTING = 8

/** A IIIF manifest's canvases or a collection's members; `above` holds the enclosing collections. */
async function listIiif(
  url: string,
  { doc: read, ...options }: UrlOptions,
  s?: AbortSignal,
  above: readonly { url: string; id: unknown }[] = [],
): Promise<Required<Pick<OpenedSlides, 'candidates' | 'skipped'>>> {
  if (above.length >= MAX_NESTING)
    throw new Error(`${url}: over ${MAX_NESTING} nested IIIF collections`)
  const { parseIiifManifest } = await import('./iiifManifest')
  const own = { ...options, fetch: originFetch(options.fetch, url) }
  const doc = parseIiifManifest(
    read ?? (await readJson(url, own.fetch, anySignal(options.signal, s))),
    url,
  )
  const chain = [...above, { url, id: doc.id }]
  const { skipped } = doc
  const candidates: SlideCandidate[] = []
  for (const m of doc.members) {
    if (chain.some((c) => c.url === m.url || c.id === m.url))
      skipped.push({ label: m.label, reason: 'a collection it is in' })
    else
      candidates.push({
        kind: 'iiif-manifest',
        label: m.label,
        list: async (s) => (await listIiif(m.url, own, s, chain)).candidates,
        open: () =>
          Promise.reject(new Error(`${m.url}: call list(), not open()`)),
      })
  }
  const credited = {
    ...own,
    attribution: options.attribution ?? doc.attribution,
  }
  // `own.fetch` already refuses these; a reopen has only the image's URL.
  const foreign = (image: string) =>
    chain.some((c) => new URL(c.url).origin !== new URL(image).origin)
  for (const image of doc.images)
    candidates.push({
      kind: 'iiif',
      label: image.label,
      open: (s) =>
        openUrl(
          'iiif',
          image.url,
          { ...credited, foreign: foreign(image.url) },
          s,
        ),
    })
  if (!candidates.length)
    throw new Error(
      `${url}: nothing to open${skipped[0] ? `: ${skipped[0].reason}` : ''}`,
    )
  return { candidates, skipped }
}

/** A DICOMweb series' slides, as an index of its files lists them. */
async function listSeries(
  url: string,
  options: OpenSlideOptions,
): Promise<Required<Pick<OpenedSlides, 'candidates' | 'skipped'>>> {
  const index = await indexSeries(url, options.fetch, options.signal)
  const skipped = index.skipped.map((k) => ({
    label: k.file,
    reason: k.message,
  }))
  if (!index.slides.length)
    throw new Error(
      `${url}: no tiled DICOM-WSI slide${skipped[0] ? `: ${skipped[0].reason}` : ''}`,
    )
  return {
    candidates: index.slides.map((s) => ({
      kind: 'dicomweb',
      label: `${s.container ?? s.series} path ${s.opticalPath} z ${s.focalPlane}`,
      open: (signal) =>
        openUrl('dicomweb', url, { ...options, slide: s }, signal),
    })),
    skipped,
  }
}

async function indexSeries(
  url: string,
  fetch?: SlideFetch,
  signal?: AbortSignal,
) {
  const metadata = new URL(url)
  metadata.pathname = `${metadata.pathname.replace(/\/+$/, '')}/metadata`
  const doc = await readJson(metadata.href, slideFetch(fetch), signal)
  if (!Array.isArray(doc)) throw new Error('DICOMweb metadata is not a list')
  const { indexDicomWsiMetadata } = await import('./dicomJson')
  return indexDicomWsiMetadata(doc)
}

/** Names a slide of a series whatever order the server lists its instances in. */
const slideKey = (s: DicomJsonSlide) =>
  [
    s.opticalPath,
    s.focalPlane,
    ...(s.levels[0]?.instances ?? []).map((i) => s.instances[i]?.id).sort(),
  ].join(' ')

function tiffCandidate(
  file: File,
  files: readonly File[],
  options: OpenSlideOptions,
): SlideCandidate {
  const folder = filePath(file).slice(0, -file.name.length)
  return {
    kind: 'tiff',
    label: file.name,
    open: async (s) => {
      const signal = anySignal(options.signal, s)
      const [{ fromBlob }, { TiffSlideSource }] = await Promise.all([
        import('@niivue/geotiff-rs'),
        import('./tiff'),
      ])
      signal?.throwIfAborted()
      const tiff = await fromBlob(file)
      try {
        return described(
          await TiffSlideSource.fromGeoTIFF(tiff, {
            id: file.name,
            ...options.tiff,
            pool: options.pool,
            attribution: options.attribution,
            signal,
            openLinked: async (name) => {
              const other = files.find((f) => filePath(f) === folder + name)
              if (!other) throw new Error('not among the files given')
              return fromBlob(other)
            },
          }),
          filePath(file),
          'tiff',
          options.tiff?.placement === false
            ? { local: true, placement: false }
            : { local: true },
        )
      } catch (err) {
        // Not adopted by a source: closed here.
        Promise.resolve(tiff.close()).catch(() => {})
        throw err
      }
    },
  }
}

/** `URL.parse` (Chrome 126, Safari 18) for the browsers NiiVue supports. */
function parseUrl(url: string, base?: string): URL | null {
  try {
    return new URL(url, base)
  } catch {
    return null
  }
}

/**
 * `baseUrl` as a path on the manifest's origin. A saved document drops
 * URL-valued params (they may be signed), and a path carries no host,
 * query or credentials. A cross-origin base is not saved: the reopen falls
 * back to the manifest URL.
 */
function basePath(baseUrl: string, manifestUrl: string): string | undefined {
  const b = parseUrl(baseUrl, manifestUrl)
  // `//x` would read as a host on reopen.
  if (
    !b ||
    b.origin !== parseUrl(manifestUrl)?.origin ||
    b.pathname.startsWith('//')
  )
    return undefined
  return b.pathname
}

async function openUrl(
  kind: SlideKind,
  url: string,
  options: UrlOptions,
  s?: AbortSignal,
): Promise<SlideTileSource> {
  const extra: Parameters<typeof described>[3] = {}
  if (options.foreign) extra.foreign = true
  const { slide } = options
  if (slide) extra.slide = typeof slide === 'string' ? slide : slideKey(slide)
  if (
    (kind === 'tiff' || kind === 'dicom-tiff') &&
    options.tiff?.placement === false
  )
    extra.placement = false
  if (kind === 'manifest' && options.baseUrl) {
    const path = basePath(options.baseUrl, url)
    if (path) extra.baseUrl = path
  }
  const source = await openSource(kind, url, options, s)
  const credit = cleanAttribution(options.attribution)
  if (credit) source.manifest.attribution = credit
  return described(source, url, kind, extra)
}

async function openSource(
  kind: SlideKind,
  url: string,
  {
    fetch: fetchImpl,
    pool,
    baseUrl,
    attribution,
    tiff,
    signal: s0,
    doc,
    slide: wanted,
  }: UrlOptions,
  s?: AbortSignal,
): Promise<SlideTileSource> {
  const signal = anySignal(s0, s)
  signal?.throwIfAborted()
  switch (kind) {
    case 'zarr': {
      const { ZarrSlideSource } = await import('./zarr/zarrSlideSource')
      return ZarrSlideSource.fromUrl(url, {
        signal,
        // The loader passes a plain init, so a spreading wrapper keeps Range and signal.
        fetch: fetchImpl,
      })
    }
    case 'precomputed': {
      const [{ ZarrSlideSource }, { precomputedStore }] = await Promise.all([
        import('./zarr/zarrSlideSource'),
        import('./zarr/precomputedStore'),
      ])
      return ZarrSlideSource.fromUrl(url, {
        signal,
        fetch: fetchImpl,
        adapter: precomputedStore,
      })
    }
    case 'dzi': {
      const { DziSource } = await import('./dziSource')
      return DziSource.fromUrl(url, undefined, signal, fetchImpl)
    }
    case 'iiif': {
      const { IiifImageSource } = await import('./iiifImageSource')
      const opts = { fetch: fetchImpl, signal }
      return doc
        ? IiifImageSource.fromInfo(doc, url, opts)
        : IiifImageSource.fromUrl(url, opts)
    }
    case 'dicomweb': {
      const slide =
        typeof wanted === 'object'
          ? wanted
          : (await indexSeries(url, fetchImpl, signal)).slides.find(
              (x) => slideKey(x) === wanted,
            )
      if (!slide) throw new Error(`${url}: the series has no such slide`)
      const { DicomWebWsiSource } = await import('./dicomWebWsiSource')
      return DicomWebWsiSource.open(
        slide,
        { seriesUrl: url, fetch: fetchImpl },
        signal,
      )
    }
    case 'fits': {
      const { openFits, openFitsImage } = await import('./fits')
      const file = await openFits(url, fetchImpl, signal)
      const image = wanted
        ? file.images.find((i) => String(i.hdu) === wanted)
        : file.images[0]
      if (!image) throw new Error(`${url}: no image in HDU ${wanted}`)
      return openFitsImage(file, image, fileName(url), signal)
    }
    case 'manifest': {
      const manifest = (doc ??
        (await readJson(url, slideFetch(fetchImpl), signal))) as NVSlideManifest
      // A manifest is untrusted: its own attribution is cleaned too.
      return new ManifestRangeSource(
        { ...manifest, attribution: cleanAttribution(manifest.attribution) },
        { fetch: fetchImpl, manifestUrl: url, baseUrl: baseUrl ?? url },
      )
    }
    default: {
      if (kind === 'vsi')
        throw new Error(`${url}: a .vsi slide by URL; open its folder instead`)
      if (kind === 'czi')
        throw new Error(`${url}: a .czi slide by URL; open the file instead`)
      // A DICOM file served alone has no tile index to read by Range.
      if (kind === 'dicom')
        throw new Error(`${url}: a DICOM file by URL; host a manifest instead`)
      const { TiffSlideSource } = await import('./tiff')
      return TiffSlideSource.fromUrl(url, {
        ...tiff,
        fetch: fetchImpl,
        pool,
        signal,
        attribution, // each plane's manifest is built from it
      })
    }
  }
}
