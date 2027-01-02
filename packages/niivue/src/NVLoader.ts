export function getName(
  pathOrFile: string | { name?: string } | null | undefined,
): string {
  if (typeof pathOrFile === 'string') return pathOrFile
  if (pathOrFile && typeof pathOrFile.name === 'string') return pathOrFile.name
  return ''
}

/** `url` without query, fragment, user info or a `;jsessionid=` path param. */
export function bareUrl(url: string): string {
  let bare: string
  try {
    const u = new URL(url)
    u.username = ''
    u.password = ''
    u.search = ''
    u.hash = ''
    bare = u.href
  } catch {
    // Not absolute: still drop user info, protocol-relative (`//u:p@h`) too.
    bare = url
      .split(/[?#]/)[0]
      .replace(/^((?:[a-z][a-z0-9+.-]*:)?\/\/)[^/@]*@/i, '$1')
  }
  return bare.replace(/;jsessionid=[^/]*/gi, '')
}

/** An item's name for a message. One loaded without a name has its URL, which
 * may be signed and relative, and outlives a rewritten link. */
export function bareName(item: { name?: string; url?: string }): string {
  const name = item.name ?? item.url ?? ''
  return /^([a-z][a-z0-9+.-]*:)?\/\/|[?#]\S*=|;jsessionid=/i.test(name)
    ? bareUrl(name)
    : name
}

/** `error`'s message with every URL in it bare: `urls`, those it may quote
 * (one can hold spaces), then any other, such as one a host signed itself. */
export function safeErrorMessage(error: unknown, ...urls: unknown[]): string {
  let message: string
  try {
    message = String(error instanceof Error ? error.message : error)
  } catch {
    return 'Unknown error'
  }
  // Longest first: one URL may be the start of the other.
  const known = urls
    .filter((u) => typeof u === 'string')
    .sort((a, b) => b.length - a.length)
  for (const u of known) {
    if (bareUrl(u) === u) continue
    // With what follows it: the message may quote a longer URL that starts with
    // `u`, whose rest can hold a signature. Closing punctuation is not URL.
    const quoted = new RegExp(
      `${u.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:[^\\s"<>]*[^\\s"<>.,:;!?)\\]}'])?`,
      'g',
    )
    message = message.replace(quoted, bareUrl)
  }
  return message
    .replace(/[a-z][a-z0-9+.-]{0,30}:\/\/[^\s"<>]+/gi, bareUrl)
    .replace(/[^\s"<>]+/g, (word) => bareName({ name: word }))
}

/**
 * Opt an HTMLImageElement into CORS-clean loading. Call BEFORE setting
 * `img.src`. Required for any image that will later be uploaded to a GPU
 * texture: both WebGL2 `texImage2D` and WebGPU `copyExternalImageToTexture`
 * refuse tainted cross-origin bitmaps. Setting the attribute unconditionally
 * is spec-safe: same-origin requests pass regardless, `blob:`/`data:` URLs
 * ignore it, and cross-origin servers must send `Access-Control-Allow-Origin`
 * (standard for CDNs and `raw.githubusercontent.com`).
 */
function applyCORS(img: HTMLImageElement): void {
  img.crossOrigin = 'anonymous'
}

/**
 * Largest width or height accepted for an image NiiVue decodes for display
 * (thumbnail, matcap, 2D image volume): a few-kilobyte PNG can declare a size
 * that decodes to gigabytes (#385, #511).
 */
export const MAX_IMAGE_SIDE = 8192

/**
 * Load `src` into a CORS-clean image element, refusing it when a side exceeds
 * `MAX_IMAGE_SIDE`. Browsers decode lazily: `load` fires once the size is
 * known, and the pixels are decoded only when drawn or uploaded, so the check
 * runs before the large allocation.
 */
export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      const { naturalWidth: w, naturalHeight: h } = img
      if (w > MAX_IMAGE_SIDE || h > MAX_IMAGE_SIDE) {
        img.src = ''
        reject(
          new Error(
            `Image ${src.slice(0, 80)} is ${w}x${h}, larger than ${MAX_IMAGE_SIDE} on a side`,
          ),
        )
        return
      }
      resolve(img)
    }
    img.onerror = () =>
      reject(new Error(`Failed to load image ${src.slice(0, 80)}`))
    applyCORS(img)
    img.src = src
  })
}

export function getFileExt(
  pathOrFile: string | { name?: string } | null | undefined,
  upperCase = true,
): string {
  // Strip any URL `?query` / `#fragment` before parsing the extension, else a
  // signed/cache-busted URL like `image.nii.gz?token=...` (or `...#v1`) yields a
  // bogus ext ("GZ?TOKEN..."), breaking format routing for volumes, signals,
  // meshes, tracts, and layers. Only for URL STRINGS — a local File's `.name` can
  // legally contain `#`/`?` on some platforms, so leave it intact.
  const raw = getName(pathOrFile)
  const cleanName = typeof pathOrFile === 'string' ? raw.split(/[?#]/)[0] : raw
  if (!cleanName) return ''
  const re = /(?:\.([^.]+))?$/
  let ext = re.exec(cleanName)?.[1] ?? ''
  ext = ext.toUpperCase()
  if (ext === 'GZ') {
    // img.trk.gz -> trk
    ext = re.exec(cleanName.slice(0, -3))?.[1] ?? ''
    ext = ext.toUpperCase()
  } else if (ext === 'CBOR') {
    // img.iwi.cbor -> IWI.CBOR
    const endExt = ext
    ext = re.exec(cleanName.slice(0, -5))?.[1] ?? ''
    ext = `${ext.toUpperCase()}.${endExt}`
  }
  return upperCase ? ext : ext.toLowerCase()
}

/** A known URL suffix wins over the display name. Object URLs may supply
 * a filename via `name` or OpenNeuro's `?filename=` parameter. */
export function resolveFormat(
  url: string | File,
  name: string | undefined,
  isKnown: (ext: string) => boolean,
): { ext: string; source: string | File } {
  const ext = getFileExt(url)
  if (typeof url !== 'string' || isKnown(ext)) return { ext, source: url }
  if (name && name !== url) {
    const named = getFileExt(name)
    if (isKnown(named)) return { ext: named, source: name }
  }
  const path = url.split('#', 1)[0]
  const query = path.indexOf('?')
  if (query >= 0) {
    const filename = new URLSearchParams(path.slice(query + 1)).get('filename')
    const named = getFileExt(filename)
    if (filename && isKnown(named)) return { ext: named, source: filename }
  }
  return { ext, source: url }
}

/** Build an extension → module map from a module registry (`_registry.ts`). */
export function buildExtensionMap<T extends { extensions?: string[] }>(
  modules: Record<string, T>,
  skipSelf?: string,
): Map<string, T> {
  const map = new Map<string, T>()
  for (const [path, mod] of Object.entries(modules)) {
    if (skipSelf && path === skipSelf) continue
    for (const e of mod.extensions ?? []) {
      map.set(e.toUpperCase(), mod)
    }
  }
  return map
}

/** Thin extension registry facade over `buildExtensionMap`. */
export function createExtensionRegistry<T extends { extensions?: string[] }>(
  modules: Record<string, T>,
): {
  map: Map<string, T>
  extensions: () => string[]
  has: (ext: string) => boolean
  get: (ext: string) => T | undefined
} {
  const map = buildExtensionMap<T>(modules)
  return {
    map,
    extensions: () => Array.from(map.keys()).sort(),
    has: (ext: string) => map.has(ext.toUpperCase()),
    get: (ext: string) => map.get(ext.toUpperCase()),
  }
}

type ReaderModule<A extends unknown[], R> = {
  extensions?: string[]
  read: (buffer: ArrayBuffer, ...args: A) => R | Promise<R>
}

/** Register `fromExt` as `converter` followed by the built-in reader for `toExt`. */
export function registerConvertedReader<A extends unknown[], R>(
  readerByExt: Map<string, ReaderModule<A, R>>,
  kind: string,
  fromExt: string,
  toExt: string,
  converter: (
    buffer: ArrayBuffer,
  ) => ArrayBuffer | Uint8Array | Promise<ArrayBuffer | Uint8Array>,
): void {
  const targetReader = readerByExt.get(toExt.toUpperCase())
  if (!targetReader) {
    throw new Error(`No built-in ${kind} reader for target format "${toExt}"`)
  }
  readerByExt.set(fromExt.toUpperCase(), {
    extensions: [fromExt.toUpperCase()],
    read: async (buffer, ...args) => {
      const converted = await converter(buffer)
      const ab =
        converted instanceof ArrayBuffer
          ? converted
          : (new Uint8Array(converted).buffer as ArrayBuffer)
      return targetReader.read(ab, ...args)
    },
  })
}

/** Newline-delimited text lines of a binary file; `pos` is the byte after the last line read. */
export class LineReader {
  pos = 0
  readonly bytes: Uint8Array
  constructor(buffer: ArrayBufferLike) {
    this.bytes = new Uint8Array(buffer)
  }
  readLine(skipBlank = true): string {
    const { bytes } = this
    const len = bytes.length
    if (skipBlank) {
      while (this.pos < len && bytes[this.pos] === 10) this.pos++
    }
    const start = this.pos
    while (this.pos < len && bytes[this.pos] !== 10) this.pos++
    this.pos++ // skip EOLN
    return new TextDecoder().decode(bytes.subarray(start, this.pos - 1))
  }
}

export async function fetchOk(
  url: string,
  fetchImpl: typeof fetch = fetch,
  init?: RequestInit,
): Promise<Response> {
  const resp = await fetchImpl(url, init)
  if (!resp.ok) {
    throw new Error(
      `fetchVolume failed to load ${bareUrl(url)}: ${resp.status} ${resp.statusText}`,
    )
  }
  return resp
}

export async function fetchFile(input: string | File): Promise<ArrayBuffer> {
  return (input instanceof File ? input : await fetchOk(input)).arrayBuffer()
}

/** `url` downloaded through `fetchImpl` into a `File` with the base name of `name`. */
export async function fetchAsFile(
  url: string,
  name: string,
  fetchImpl: typeof fetch,
): Promise<File> {
  const blob = await (await fetchOk(url, fetchImpl)).blob()
  // The readers take a File's name as it is, so no query may hide its extension.
  return new File([blob], name.replace(/[?#].*$/s, '').replace(/^.*[\\/]/s, ''))
}
