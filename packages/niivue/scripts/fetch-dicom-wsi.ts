// Download one DICOM-WSI series from the public NCI Imaging Data Commons (IDC)
// bucket into public/dicom-wsi/<name>/, then write a `manifest.json` sidecar
// describing each pyramid level's JPEG tiles by byte offset+length so the
// `slides.html` example can stream tiles directly with HTTP Range requests --
// no backend, only static file serving.
//
// The manifest comes from nv-ext-tile's DICOM-WSI indexer
// (packages/nv-ext-tile/scripts/build-manifest.ts). NVSlide fetches each tile
// via `Range: bytes=...` and decodes it in-browser.
//
// The downloaded series + manifest are multi-hundred-MB and are gitignored
// (see .gitignore); run this script once to make the source available.
//
// Usage:
//   bun run scripts/fetch-dicom-wsi.ts                      # default CPTAC-BRCA
//   bun run scripts/fetch-dicom-wsi.ts --series=<uuid>      # another IDC series
//   bun run scripts/fetch-dicom-wsi.ts --series=<uuid> --name=tcga-kich-001
//   bun run scripts/fetch-dicom-wsi.ts --force              # re-download + rebuild
//
// Restart the dev server after fetching so vite serves the new files.

import { spawnSync } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import url from 'node:url'

const __dirname = path.dirname(url.fileURLToPath(import.meta.url))

// Default: a real CPTAC-BRCA whole-slide pyramid on idc-open-data -- 7
// instances, ~487 MB, a 4-level TILED_FULL JPEG pyramid (53783x49534 base down
// to 1680x1547) plus label/overview/thumbnail. Verified anonymously readable.
// Pick another series UUID from https://portal.imaging.datacommons.cancer.gov/
// (it is the bucket key: `s3://idc-open-data/<series-uuid>/`).
const DEFAULT_SERIES = '37cb2625-cd6b-40f8-9c95-e0168ce52d0f'

interface Options {
  bucket: string
  seriesUuid: string
  name: string
  outDir: string
  concurrency: number
  force: boolean
  maxBytes: number
}

interface S3Object {
  key: string
  size: number
}

function parseArgs(): Options {
  const args = new Map<string, string>()
  for (const raw of process.argv.slice(2)) {
    const m = /^--([^=]+)=(.*)$/.exec(raw)
    if (m) args.set(m[1] ?? '', m[2] ?? '')
    else if (raw.startsWith('--')) args.set(raw.slice(2), 'true')
  }
  const env = process.env
  const bucket = args.get('bucket') ?? env.IDC_BUCKET ?? 'idc-open-data'
  const seriesUuid = args.get('series') ?? env.IDC_SERIES_UUID ?? DEFAULT_SERIES
  if (!/^[0-9a-f-]{36}$/i.test(seriesUuid)) {
    throw new Error(`series UUID must be a 36-char UUID, got '${seriesUuid}'`)
  }
  // Default to a stable readable name for the bundled series, else a short
  // prefix of the UUID so the fixture is recognizable in `ls`.
  const defaultName =
    seriesUuid === DEFAULT_SERIES
      ? 'cptac-brca'
      : `idc-${seriesUuid.slice(0, 8)}`
  const name = args.get('name') ?? defaultName
  const concurrency = Math.max(
    1,
    Number(args.get('concurrency') ?? env.FETCH_CONCURRENCY ?? '8'),
  )
  const force = args.get('force') === 'true'
  const maxBytes =
    Number(args.get('max-mb') ?? env.DICOM_WSI_MAX_MB ?? '5000') * 1024 * 1024
  if (!Number.isFinite(maxBytes) || maxBytes <= 0) {
    throw new Error(
      `max-mb must be a positive number, got ${args.get('max-mb')}`,
    )
  }
  const defaultOut = path.resolve(__dirname, '..', 'public', 'dicom-wsi', name)
  return {
    bucket,
    seriesUuid,
    name,
    outDir: path.resolve(args.get('out') ?? env.DICOM_WSI_OUT ?? defaultOut),
    concurrency,
    force,
    maxBytes,
  }
}

// Anonymous S3 ListObjectsV2 over virtual-host HTTPS. The XML response is small
// enough that a regex parse beats pulling in an XML dependency.
async function* listObjects(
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

async function fileExists(p: string): Promise<boolean> {
  try {
    await fs.access(p)
    return true
  } catch {
    return false
  }
}

async function downloadObject(
  bucket: string,
  key: string,
  dest: string,
): Promise<void> {
  const tmp = `${dest}.part`
  const srcUrl = `https://${bucket}.s3.amazonaws.com/${key
    .split('/')
    .map(encodeURIComponent)
    .join('/')}`
  const res = await fetch(srcUrl)
  if (!res.ok || !res.body) {
    throw new Error(`${srcUrl}: ${res.status} ${res.statusText}`)
  }
  await fs.mkdir(path.dirname(tmp), { recursive: true })
  // Buffer to RAM before writing: Bun.write(path, Response) can stall on
  // darwin. DICOM-WSI instances are typically <100MB each.
  await Bun.write(tmp, await res.arrayBuffer())
  await fs.rename(tmp, dest)
}

async function runWithConcurrency<T>(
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

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`
}

// The manifest builder lives in nv-ext-tile (its DICOM-WSI indexer); niivue must
// not depend on that package, so run its script as a separate process.
// Writes <slideDir>/manifest.json from <slideDir>/files/.
export function buildManifest(id: string, slideDir: string): void {
  const script = path.resolve(
    __dirname,
    '../../nv-ext-tile/scripts/build-manifest.ts',
  )
  const r = spawnSync(process.execPath, [script, slideDir, id], {
    stdio: 'inherit',
  })
  if (r.status !== 0) throw new Error(`manifest build failed for ${id}`)
}

async function main(): Promise<void> {
  const opts = parseArgs()
  const filesDir = path.join(opts.outDir, 'files')

  console.log('Fetching DICOM-WSI series:')
  console.log(`  bucket: ${opts.bucket}`)
  console.log(`  series: ${opts.seriesUuid}`)
  console.log(`  dest:   ${opts.outDir}`)

  await fs.mkdir(filesDir, { recursive: true })

  // IDC layout: s3://idc-open-data/<series-uuid>/<instance-uuid>.dcm
  const prefix = `${opts.seriesUuid}/`
  console.log(`  listing s3://${opts.bucket}/${prefix} ...`)
  const all: S3Object[] = []
  for await (const obj of listObjects(opts.bucket, prefix)) {
    if (obj.key.endsWith('.dcm')) all.push(obj)
  }
  if (all.length === 0) {
    throw new Error(
      `No .dcm objects under s3://${opts.bucket}/${prefix} -- series UUID may be wrong or private.`,
    )
  }
  const totalBytes = all.reduce((s, o) => s + o.size, 0)
  console.log(`  ${all.length} .dcm file(s), ${formatBytes(totalBytes)}`)
  if (totalBytes > opts.maxBytes && !opts.force) {
    throw new Error(
      `Total ${formatBytes(totalBytes)} exceeds cap ${formatBytes(opts.maxBytes)}. ` +
        'Pass --max-mb=N to raise it, or --force to ignore.',
    )
  }

  let downloaded = 0
  let skipped = 0
  let failed = 0
  await runWithConcurrency(all, opts.concurrency, async (obj) => {
    const dest = path.join(filesDir, path.basename(obj.key))
    if (!opts.force && (await fileExists(dest))) {
      skipped += 1
      return
    }
    try {
      await downloadObject(opts.bucket, obj.key, dest)
      downloaded += 1
    } catch (err) {
      failed += 1
      console.warn(
        `  [fail] ${path.basename(obj.key)}: ${err instanceof Error ? err.message : err}`,
      )
    }
  })
  console.log(`  downloaded=${downloaded} skipped=${skipped} failed=${failed}`)
  if (failed > 0) {
    throw new Error(
      'Some .dcm files failed to download; not building manifest.',
    )
  }

  console.log('  building manifest.json ...')
  buildManifest(opts.name, opts.outDir)
  console.log(
    `\nRestart the dev server, then pick "${opts.name}" in slides.html.`,
  )
}

// Only run the IDC download when invoked directly; importing this module (e.g.
// fetch-openslide-dicom.ts reusing buildManifest) must not trigger a download.
if (import.meta.main) {
  main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err)
    process.exit(1)
  })
}
