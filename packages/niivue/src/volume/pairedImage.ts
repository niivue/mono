import { log } from '@/logger'
import { bareUrl } from '@/NVLoader'

/**
 * Detached-header pairing for URL loads.
 *
 * An AFNI dataset is a `.HEAD` text header plus a `.BRIK` (or `.BRIK.gz`) data
 * file next to it. The AFNI reader needs both, so a caller that passes only the
 * `.HEAD` URL would otherwise fail with "pairedImgData not set". The original
 * NiiVue derived the data URL from the header URL; this module does the same
 * for URL (string) loads that give no explicit `urlImageData`.
 *
 * A NIfTI pair (`.hdr` plus `.img` or `.img.gz`) works the same way. The other
 * detached formats name their data file inside the header (NRRD `data file`,
 * MetaImage `ElementDataFile`, MRtrix `file:`), so it cannot be derived from
 * the URL alone.
 */

/** Split a URL string into its path and its `?query` / `#fragment` suffix. */
export function splitUrlSuffix(url: string): { path: string; suffix: string } {
  const cut = url.search(/[?#]/)
  return cut < 0
    ? { path: url, suffix: '' }
    : { path: url.slice(0, cut), suffix: url.slice(cut) }
}

/**
 * The data-file URLs to try for a detached header URL, in order of preference,
 * or `[]` when the URL is not a detached header this module pairs.
 *
 * `x+orig.HEAD` -> `x+orig.BRIK`, `x+orig.BRIK.gz`; `x.hdr` -> `x.img`,
 * `x.img.gz`. The extension match is case-insensitive; a lowercase header
 * extension pairs with lowercase data (`.brik`, `.img`), anything else with
 * uppercase. A `?query` or `#fragment` (an access token or cache buster) is
 * carried over to each candidate unchanged. That does not keep a presigned URL (for example S3) valid: its signature covers the path,
 * so it fails once the extension changes. Callers with presigned URLs must
 * pass a separately signed `urlImageData`.
 */
export function pairedImageUrlCandidates(url: string): string[] {
  const { path, suffix } = splitUrlSuffix(url)
  const match = /\.(head|hdr)$/i.exec(path)
  if (!match) return []
  const stem = path.slice(0, match.index)
  const header = match[1].toLowerCase()
  const dataExt = header === 'hdr' ? 'img' : 'brik'
  const data = match[1] === header ? dataExt : dataExt.toUpperCase()
  return [`${stem}.${data}${suffix}`, `${stem}.${data}.gz${suffix}`]
}

/** Whether a document may link `url` alone: no detached data, or the sibling the loader finds. */
export function isPairedDataLinkable(
  url: string | undefined,
  pairedData: string | File | undefined,
): boolean {
  return (
    pairedData == null ||
    (typeof pairedData === 'string' &&
      pairedImageUrlCandidates(url ?? '').includes(pairedData))
  )
}

/**
 * Whether `url` answers a GET with a success status. The body is cancelled as
 * soon as the status is known, so a large data file is not downloaded twice.
 * GET rather than HEAD because some servers reject HEAD requests.
 * An HTML page is not a data file: an SPA host or dev server can answer a
 * missing path with its index page and a 200.
 */
async function urlExists(
  url: string,
  fetchImpl: typeof fetch,
): Promise<boolean> {
  const controller = new AbortController()
  try {
    const response = await fetchImpl(url, { signal: controller.signal })
    const type = response.headers.get('content-type') ?? ''
    return response.ok && !type.toLowerCase().startsWith('text/html')
  } catch {
    // Network error, CORS rejection, or an invalid URL: treat as absent.
    return false
  } finally {
    controller.abort()
  }
}

/**
 * The paired image data for a volume load. An explicit `urlImageData` always
 * wins. Otherwise, for a URL whose path ends in `.HEAD` or `.hdr`, the first
 * candidate from {@link pairedImageUrlCandidates} that exists is returned.
 * Returns `null` when nothing applies or nothing was found; the reader then
 * reports the missing data as before.
 *
 * File loads are never probed: a dropped `File` has no siblings to fetch.
 */
export async function resolvePairedImage(
  url: string | File,
  urlImageData: string | File | null | undefined,
  fetchImpl: typeof fetch = fetch,
): Promise<string | File | null> {
  if (urlImageData != null) return urlImageData
  if (typeof url !== 'string') return null
  const candidates = pairedImageUrlCandidates(url)
  for (const candidate of candidates) {
    if (await urlExists(candidate, fetchImpl)) return candidate
  }
  if (candidates.length > 0) {
    log.warn(
      `No paired image data found for ${bareUrl(url)} (tried ${candidates.map(bareUrl).join(', ')}); pass urlImageData to name it explicitly`,
    )
  }
  return null
}
