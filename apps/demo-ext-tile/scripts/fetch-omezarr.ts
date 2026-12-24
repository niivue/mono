// Download an Open SciVis OME-Zarr volume into public/omezarr/<id>/ so the
// `range.html` chunk-streaming example streams it from disk instead of the
// network. The stores are NOT checked into git (see .gitignore).
//
// This is an OPTIONAL speed-up, not a prerequisite: the bucket serves CORS
// headers and honours Range, so range.html falls back to streaming every store
// straight from it. Mirroring locally cuts latency, and it is the only way to
// work offline. range.html prefers whichever base offers the MOST levels, so a
// default (two-coarsest) fetch does not hide the finer levels upstream.
//
// These are OME-Zarr 0.5 (Zarr v3) pyramids in the public `ome-zarr-scivis` S3
// bucket. The demo only supports uint8/uint16 scalar stores, so the catalog
// below is limited to those. At full resolution they are multi-gigabyte, so by
// default this fetches only the two coarsest levels -- enough for the demo to
// render. Use --levels / --all to pull more.
//
// Usage:
//   bun run scripts/fetch-omezarr.ts --list                 # show catalog
//   bun run scripts/fetch-omezarr.ts --name=kingsnake       # coarse levels
//   bun run scripts/fetch-omezarr.ts --name=richtmyer_meshkov --all
//   bun run scripts/fetch-omezarr.ts --name=kingsnake --levels=2,3
//   bun run scripts/fetch-omezarr.ts --name=kingsnake --force
//
// Restart the dev server after fetching so vite serves the new files.

import path from 'node:path'
import url from 'node:url'
import {
  downloadObject,
  fileExists,
  formatBytes,
  listObjects,
  runWithConcurrency,
  type S3Object,
} from '@niivue/dev-images/s3-fetch'

const __dirname = path.dirname(url.fileURLToPath(import.meta.url))

const BUCKET = 'ome-zarr-scivis'
const BASE_PREFIX = 'v0.5/96x2/'

interface CatalogEntry {
  // Store leaf without the `.ome.zarr` suffix; also the fixture dir name.
  name: string
  label: string
  // Number of pyramid levels (scale0..scaleN-1); largest index is coarsest.
  levelCount: number
}

// uint8/uint16/int16 scivis stores (what range.html supports). float32 stores
// (e.g. miranda) are intentionally omitted.
const CATALOG: CatalogEntry[] = [
  {
    name: 'richtmyer_meshkov',
    label: 'instability sim, 2048x2048x1920, uint8, 5 levels',
    levelCount: 5,
  },
  {
    name: 'kingsnake',
    label: 'snake microCT, 1024x1024x795, uint8, 4 levels',
    levelCount: 4,
  },
]
// NOT in the catalog: the Open SciVis `pig_heart` store. Its pyramid is broken
// upstream in a way no renderer can compensate for -- scale0 is clean but covers
// only 25% of its declared z extent, and every complete level is Z-banded on the
// chunk grid (scale1 zeroes local z 54..80 of every 81-deep chunk). See the
// screening rule at the top of src/range.js before adding a new store here.

interface Options {
  list: boolean
  name: string
  all: boolean
  levels: number[]
  force: boolean
  concurrency: number
  out: string | null
}

function parseArgs(): Options {
  const flags = new Map<string, string>()
  for (const raw of process.argv.slice(2)) {
    const m = /^--([^=]+)=(.*)$/.exec(raw)
    if (m) flags.set(m[1] ?? '', m[2] ?? '')
    else if (raw.startsWith('--')) flags.set(raw.slice(2), 'true')
  }
  const env = process.env
  const concurrency = Math.max(
    1,
    Number(flags.get('concurrency') ?? env.FETCH_CONCURRENCY ?? '8'),
  )
  const levels = (flags.get('levels') ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0) // Number('') === 0, so drop empties first
    .map((s) => Number(s))
    .filter((n) => Number.isInteger(n) && n >= 0)
  return {
    list: flags.get('list') === 'true',
    name: flags.get('name') ?? env.OMEZARR_NAME ?? '',
    all: flags.get('all') === 'true',
    levels,
    force: flags.get('force') === 'true',
    concurrency,
    out: flags.get('out') ?? env.OMEZARR_OUT ?? null,
  }
}

// Keep an object if it is store-level metadata (the root zarr.json and any
// per-scale group zarr.json) or it belongs to one of the wanted scale levels.
function wantObject(relKey: string, wantedLevels: Set<number> | null): boolean {
  if (wantedLevels === null) return true
  const scaleMatch = /(?:^|\/)scale(\d+)\//.exec(relKey)
  if (!scaleMatch) return true // root/store metadata
  return wantedLevels.has(Number(scaleMatch[1]))
}

function printCatalog(): void {
  console.log('Open SciVis OME-Zarr stores supported by range.html:\n')
  for (const d of CATALOG) {
    console.log(`  ${d.name.padEnd(20)} ${d.label}`)
  }
  console.log('\nPick one with --name=<name>.')
}

// Default coarse levels: the two coarsest (largest scale indices), which are
// small (tens of MB) and give the demo a usable progressive view.
function defaultLevels(entry: CatalogEntry): number[] {
  const top = entry.levelCount - 1
  return top > 0 ? [top - 1, top] : [top]
}

async function main(): Promise<void> {
  const opts = parseArgs()
  if (opts.list || !opts.name) {
    printCatalog()
    return
  }
  const entry = CATALOG.find((d) => d.name === opts.name)
  if (!entry) {
    throw new Error(
      `Unknown store '${opts.name}'. Run with --list to see names.`,
    )
  }

  const storeId = `${entry.name}.ome.zarr`
  const storePrefix = `${BASE_PREFIX}${storeId}/`
  const outDir = path.resolve(
    opts.out ?? path.resolve(__dirname, '..', 'public', 'omezarr', storeId),
  )

  // null => keep every level; otherwise the explicit set of scale indices.
  const wantedLevels: Set<number> | null = opts.all
    ? null
    : new Set(opts.levels.length > 0 ? opts.levels : defaultLevels(entry))

  const levelLabel = wantedLevels
    ? `scale ${[...wantedLevels].sort((a, b) => a - b).join(', ')}`
    : 'all levels'
  console.log(`Fetching ${storeId} (${levelLabel})`)
  console.log(`  source: s3://${BUCKET}/${storePrefix}`)
  console.log(`  dest:   ${outDir}`)
  console.log('  listing store ...')

  const all: S3Object[] = []
  for await (const obj of listObjects(BUCKET, storePrefix)) all.push(obj)
  if (all.length === 0) {
    throw new Error('no objects found -- store may have moved')
  }

  const selected = all.filter((o) =>
    wantObject(o.key.slice(storePrefix.length), wantedLevels),
  )
  const totalBytes = selected.reduce((sum, o) => sum + o.size, 0)
  console.log(
    `  ${selected.length} / ${all.length} objects, ${formatBytes(totalBytes)}`,
  )

  let downloaded = 0
  let skipped = 0
  let failed = 0
  await runWithConcurrency(selected, opts.concurrency, async (obj) => {
    const relKey = obj.key.slice(storePrefix.length)
    const dest = path.join(outDir, relKey)
    if (!opts.force && (await fileExists(dest))) {
      skipped += 1
      return
    }
    try {
      await downloadObject(BUCKET, obj.key, dest)
      downloaded += 1
    } catch (err) {
      failed += 1
      const msg = err instanceof Error ? err.message : String(err)
      console.warn(`  [fail] ${relKey}: ${msg}`)
    }
  })

  console.log(
    `\ndone: downloaded=${downloaded} skipped=${skipped} failed=${failed}`,
  )
  console.log(
    `Restart the dev server, then pick "${entry.name}" in range.html.`,
  )
  if (failed > 0) process.exit(1)
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})
