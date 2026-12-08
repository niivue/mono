// Byte reads for a Precomputed root: whole files, byte ranges and gzip. A file
// that is absent (404, or 403 from S3) reads as undefined, as an absent
// chunk is all zeros in Neuroglancer.

import type { SlideFetch } from '@niivue/niivue'
import { rangeReplyError, readOk, refuseReply, slideFetch } from '../rangeFetch'

export interface PrecomputedIo {
  /** The file's bytes, or undefined when it does not exist. */
  get(path: string, signal?: AbortSignal): Promise<Uint8Array | undefined>
  /** Bytes `[start, end)` of the file, or undefined when it does not exist. */
  getRange(
    path: string,
    start: number,
    end: number,
    signal?: AbortSignal,
  ): Promise<Uint8Array | undefined>
}

/** Reads relative to `root` (an http(s) URL with no trailing slash). */
export function httpPrecomputedIo(
  root: string,
  fetch?: SlideFetch,
): PrecomputedIo {
  const f = slideFetch(fetch)
  // GCS's XML endpoint sends CORS headers only when the bucket configures them
  // (h01-release does not); the JSON API always does, as Neuroglancer uses.
  const gcs = /^https:\/\/storage\.googleapis\.com\/([^/]+)\/?(.*)$/.exec(root)
  // S3 answers a missing key with 403 to anonymous readers when listing is off;
  // anywhere else (GCS included) a 403 is a denial and stays an error.
  const s3 = /^https?:\/\/([^/]+\.)?s3[.-]([^/]*\.)?amazonaws\.com(\/|$)/.test(
    root,
  )
  const isAbsent = (status: number): boolean =>
    status === 404 || (s3 && status === 403)
  // The object name is the decoded path: a root already %-encoded is not encoded twice.
  const prefix = gcs?.[2] ? `${decodeURIComponent(gcs[2])}/` : ''
  const url = gcs
    ? (path: string): string =>
        `https://www.googleapis.com/storage/v1/b/${gcs[1]}/o/${encodeURIComponent(prefix + path)}?alt=media`
    : (path: string): string => `${root}/${path}`
  return {
    async get(path, signal) {
      const response = await f(url(path), { signal })
      if (isAbsent(response.status)) {
        await response.body?.cancel()
        return undefined
      }
      return readOk(response, `precomputed ${path}`)
    },
    async getRange(path, start, end, signal) {
      if (end <= start) return new Uint8Array(0)
      const range = `bytes=${start}-${end - 1}`
      const response = await f(url(path), {
        signal,
        headers: { Range: range },
        // Chromium's cache has served truncated 206 bodies (see the Zarr path).
        cache: 'no-store',
      })
      if (isAbsent(response.status)) {
        await response.body?.cancel()
        return undefined
      }
      const refused = rangeReplyError(response, range)
      if (refused)
        await refuseReply(
          response,
          refused.kind === 'whole-file'
            ? `precomputed ${path}: the server ignored Range and sent the whole file`
            : `precomputed ${path}: asked for byte ${refused.want}, got ${refused.got}`,
        )
      const bytes = await readOk(response, `precomputed ${path}`)
      if (bytes.byteLength !== end - start)
        throw new Error(
          `precomputed ${path}: range ${start}-${end} returned ${bytes.byteLength} bytes`,
        )
      return bytes
    },
  }
}

/** gunzip, through the platform's DecompressionStream. */
export async function gunzip(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as Uint8Array<ArrayBuffer>])
    .stream()
    .pipeThrough(new DecompressionStream('gzip'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/** `bytes`, gunzipped when they start with the gzip magic. */
export async function maybeGunzip(bytes: Uint8Array): Promise<Uint8Array> {
  return bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b
    ? gunzip(bytes)
    : bytes
}
