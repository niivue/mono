// Helpers for the fixture fetch scripts (Bun): anonymous S3 listing and
// download, and small CLI utilities.
import fs from 'node:fs/promises'
import path from 'node:path'

export interface S3Object {
  key: string
  size: number
}

/** Anonymous S3 ListObjectsV2 over virtual-host HTTPS; a regex parse of the small XML pages. */
export async function* listObjects(
  bucket: string,
  prefix: string,
): AsyncGenerator<S3Object> {
  let token: string | undefined
  do {
    const u = new URL(`https://${bucket}.s3.amazonaws.com/`)
    u.searchParams.set('list-type', '2')
    u.searchParams.set('prefix', prefix)
    if (token) u.searchParams.set('continuation-token', token)
    const res = await fetch(u)
    if (!res.ok) {
      throw new Error(
        `S3 list failed for ${bucket} ${prefix}: ${res.status} ${res.statusText}`,
      )
    }
    const body = await res.text()
    for (const m of body.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
      const inner = m[1] ?? ''
      const keyMatch = /<Key>([^<]+)<\/Key>/.exec(inner)
      const sizeMatch = /<Size>(\d+)<\/Size>/.exec(inner)
      if (keyMatch && sizeMatch) {
        yield { key: keyMatch[1] ?? '', size: Number(sizeMatch[1]) }
      }
    }
    const nextMatch =
      /<NextContinuationToken>([^<]+)<\/NextContinuationToken>/.exec(body)
    token = nextMatch ? nextMatch[1] : undefined
  } while (token)
}

/** The public URL of `key` in `bucket`. */
export const objectUrl = (bucket: string, key: string): string =>
  `https://${bucket}.s3.amazonaws.com/${key
    .split('/')
    .map(encodeURIComponent)
    .join('/')}`

/** Download `key` to `dest` via `dest.part`, so an interrupted run leaves no partial `dest`. */
export async function downloadObject(
  bucket: string,
  key: string,
  dest: string,
): Promise<void> {
  const tmp = `${dest}.part`
  const srcUrl = objectUrl(bucket, key)
  const res = await fetch(srcUrl)
  if (!res.ok || !res.body) {
    throw new Error(`${srcUrl}: ${res.status} ${res.statusText}`)
  }
  await fs.mkdir(path.dirname(tmp), { recursive: true })
  // Buffer to RAM before writing: Bun.write(path, Response) can stall on
  // darwin. Fine for fixture-scale objects (chunks, DICOM instances <100MB).
  await Bun.write(tmp, await res.arrayBuffer())
  await fs.rename(tmp, dest)
}

export async function fileExists(p: string): Promise<boolean> {
  try {
    await fs.access(p)
    return true
  } catch {
    return false
  }
}

/** Run `worker` over `items`, at most `limit` at a time. */
export async function runWithConcurrency<T>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  let index = 0
  async function next(): Promise<void> {
    while (true) {
      const i = index
      index += 1
      if (i >= items.length) return
      await worker(items[i] as T)
    }
  }
  const runners: Array<Promise<void>> = []
  for (let i = 0; i < Math.min(limit, items.length); i++) runners.push(next())
  await Promise.all(runners)
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`
}
