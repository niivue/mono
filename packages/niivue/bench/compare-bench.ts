/**
 * Compare two niivue-benchmark-v1 JSON files.
 *
 * Usage: bun run bench/compare-bench.ts <base.json> <head.json> [flags]
 *
 *   --metric=median|mean  Statistic to compare (default median).
 *   --warn-pct=<n>        Mark scenarios WARN when head is >n% slower (default 10).
 *   --fail-pct=<n>        Exit non-zero when head is >n% slower (default 25).
 *   --noise-ms=<n>        Sub-clock-resolution floor in ms (default 0.5).
 *   --out=<path>          Also write the markdown report to <path>.
 *
 * Compares renderer and compute scenarios for the pass/fail gate, and appends
 * tile-sweep, mesh-sweep, tract, and bundle-size tables when present.
 */

import { readFile, writeFile } from 'node:fs/promises'

type Metric = 'median' | 'mean'
type Status = 'OK' | 'WARN' | 'FAIL' | 'FASTER' | 'MISSING'

interface Stats {
  median?: number
  mean?: number
}
interface Scenario {
  name: string
  dataSize?: string | number
  stats?: Stats
}
interface TileSweepRow {
  tiles: number
  stats?: Stats
}
interface MeshSweepRow {
  size: number
  count: number
  stats?: Stats
}
interface TractRow {
  nStreamlines: number
  stats?: Stats
}
interface BundleEntry {
  name: string
  minKB?: number
  gzipKB?: number
}
interface BenchJson {
  schema?: string
  reason?: string
  env?: { label?: string; gpu?: { vendor?: string; architecture?: string } }
  renderer?: Scenario[]
  compute?: Scenario[]
  sweeps?: {
    tile?: { slope?: number; intercept?: number; rows?: TileSweepRow[] }
    mesh?: MeshSweepRow[]
  }
  tract?: TractRow[]
  bundleSizes?: { entries?: BundleEntry[] }
}
interface Row {
  name: string
  base: number | null
  head: number | null
  pct: number | null
  status: Status
}

function parseFlag(name: string, fallback: number): number {
  const arg = process.argv.find((a) => a.startsWith(`--${name}=`))
  if (!arg) return fallback
  const v = Number(arg.split('=')[1])
  if (!Number.isFinite(v)) {
    console.error(`bad value for --${name}`)
    process.exit(2)
  }
  return v
}

function parseStrFlag(name: string): string | null {
  const arg = process.argv.find((a) => a.startsWith(`--${name}=`))
  return arg ? (arg.split('=')[1] ?? null) : null
}

const positional = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const [basePath, headPath] = positional
if (!basePath || !headPath) {
  console.error(
    'usage: bun run compare-bench <base.json> <head.json> [--metric=median|mean] [--warn-pct=N] [--fail-pct=N] [--out=PATH]',
  )
  process.exit(2)
}

const metricRaw = parseStrFlag('metric') ?? 'median'
if (metricRaw !== 'median' && metricRaw !== 'mean') {
  console.error('bad value for --metric (expected median or mean)')
  process.exit(2)
}
const metric: Metric = metricRaw
const warnPct = parseFlag('warn-pct', 10)
const failPct = parseFlag('fail-pct', 25)
const noiseMs = parseFlag('noise-ms', 0.5)
const outPath = parseStrFlag('out')

const base: BenchJson = JSON.parse(await readFile(basePath, 'utf8'))
const head: BenchJson = JSON.parse(await readFile(headPath, 'utf8'))

const fmtMs = (v: number | null | undefined): string =>
  v == null ? '—' : v.toFixed(3)
const fmtPct = (v: number | null): string =>
  v == null ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(1)}%`
const relPct = (b: number | undefined, h: number | undefined): number | null =>
  b == null || h == null || b === 0 ? null : ((h - b) / b) * 100

// Either side may be a CI sentinel (bootstrap base or SwiftShader head failure).
const SCHEMA = 'niivue-benchmark-v1'
const baseMissing = base.schema !== SCHEMA
const headMissing = head.schema !== SCHEMA

if (baseMissing || headMissing) {
  const usable = baseMissing ? head : base
  const usableLabel = baseMissing ? 'Head' : 'Base'
  const reasonLines: string[] = []
  if (headMissing && baseMissing) {
    reasonLines.push(
      'Both bench runs failed to produce numbers in CI — usually a ' +
        'SwiftShader/WebGPU environment issue rather than a PR-specific ' +
        'regression. Skipping comparison.',
    )
  } else if (headMissing) {
    reasonLines.push(
      'The PR-side bench failed to produce numbers in CI — usually a ' +
        'SwiftShader/WebGPU environment issue rather than a PR-specific ' +
        'regression. Reporting base (`main`) numbers only.',
    )
    reasonLines.push(`Reason recorded: \`${head.reason ?? 'unknown'}\``)
  } else {
    reasonLines.push(
      'No baseline available on `main` yet — looks like this is the first ' +
        'PR after the perf gate landed (or `main` is missing the bench ' +
        'infrastructure). Reporting head numbers only; future PRs will get ' +
        'a real comparison once this lands.',
    )
  }

  const rows: string[] = [`| Scenario | ${usableLabel} (ms) |`, '|---|---:|']
  if (!(headMissing && baseMissing)) {
    for (const s of [...(usable.renderer ?? []), ...(usable.compute ?? [])]) {
      rows.push(`| ${s.name} | ${fmtMs(s.stats?.[metric])} |`)
    }
  }

  const usableGpu = usable.env?.gpu
  const md = [
    '## NiiVue Benchmark Comparison',
    '',
    ...reasonLines,
    '',
    headMissing && baseMissing
      ? ''
      : `${usableLabel} GPU: \`${usableGpu?.vendor ?? '?'} / ${usableGpu?.architecture ?? '?'}\``,
    '',
    headMissing && baseMissing ? '' : `### ${usableLabel} scenarios`,
    '',
    ...(headMissing && baseMissing ? [] : rows),
    '',
  ].join('\n')
  console.log(md)
  if (outPath) await writeFile(outPath, md, 'utf8')
  process.exit(0)
}

function classify(
  b: number | null,
  h: number | null,
): Pick<Row, 'pct' | 'status'> {
  if (b == null || h == null) return { pct: null, status: 'MISSING' }
  if (b === 0) return { pct: null, status: h === 0 ? 'OK' : 'WARN' }
  const pct = ((h - b) / b) * 100
  let status: Status = 'OK'
  // Below the noise floor clock resolution dominates; keep pct auditable.
  if (!(b < noiseMs && h < noiseMs)) {
    if (pct >= failPct) status = 'FAIL'
    else if (pct >= warnPct) status = 'WARN'
    else if (pct <= -warnPct) status = 'FASTER'
  }
  return { pct, status }
}

function compareEntries<T extends { stats?: Stats }>(
  baseList: T[] | undefined,
  headList: T[] | undefined,
  keyOf: (item: T) => string,
  sortKeys?: (a: string, b: string) => number,
): Row[] {
  const baseMap = new Map((baseList ?? []).map((s) => [keyOf(s), s]))
  const headMap = new Map((headList ?? []).map((s) => [keyOf(s), s]))
  const names = [...new Set([...baseMap.keys(), ...headMap.keys()])].sort(
    sortKeys ?? ((a, b) => a.localeCompare(b)),
  )
  return names.map((name) => {
    const b = baseMap.get(name)?.stats?.[metric] ?? null
    const h = headMap.get(name)?.stats?.[metric] ?? null
    return { name, base: b, head: h, ...classify(b, h) }
  })
}

const baseLabel = base.env?.label || 'Base'
const headLabel = head.env?.label || 'Head'

function renderTable(
  title: string,
  rows: Row[],
  colLabel = 'Scenario',
  preamble = '',
): string {
  if (rows.length === 0) return ''
  const lines: string[] = [`### ${title}`, '']
  if (preamble) lines.push(preamble, '')
  lines.push(
    `| ${colLabel} | ${baseLabel} (ms) | ${headLabel} (ms) | Δ | Status |`,
    '|---|---:|---:|---:|---|',
  )
  for (const r of rows) {
    lines.push(
      `| ${r.name} | ${fmtMs(r.base)} | ${fmtMs(r.head)} | ${fmtPct(r.pct)} | ${r.status} |`,
    )
  }
  lines.push('')
  return lines.join('\n')
}

function renderBundles(): string {
  const bb = base.bundleSizes?.entries
  const hb = head.bundleSizes?.entries
  if (!bb?.length && !hb?.length) return ''
  const bMap = new Map((bb ?? []).map((e) => [e.name, e]))
  const hMap = new Map((hb ?? []).map((e) => [e.name, e]))
  const names = [...new Set([...bMap.keys(), ...hMap.keys()])]
  const lines = [
    '### Bundle sizes',
    '',
    `| Entry | ${baseLabel} min KB | ${headLabel} min KB | Δ | ${baseLabel} gzip KB | ${headLabel} gzip KB | Δ |`,
    '|---|---:|---:|---:|---:|---:|---:|',
  ]
  for (const name of names) {
    const b = bMap.get(name)
    const h = hMap.get(name)
    lines.push(
      `| \`${name}\` | ${fmtMs(b?.minKB)} | ${fmtMs(h?.minKB)} | ${fmtPct(relPct(b?.minKB, h?.minKB))} | ` +
        `${fmtMs(b?.gzipKB)} | ${fmtMs(h?.gzipKB)} | ${fmtPct(relPct(b?.gzipKB, h?.gzipKB))} |`,
    )
  }
  lines.push('')
  return lines.join('\n')
}

const rendererRows = compareEntries(base.renderer, head.renderer, (s) => s.name)
const computeRows = compareEntries(base.compute, head.compute, (s) =>
  s.dataSize !== undefined ? `${s.name} (${s.dataSize})` : s.name,
)
const tileRows = compareEntries(
  base.sweeps?.tile?.rows,
  head.sweeps?.tile?.rows,
  (r) => String(r.tiles),
  (a, b) => Number(a) - Number(b),
)
const meshRows = compareEntries(
  base.sweeps?.mesh,
  head.sweeps?.mesh,
  (r) => `${r.size} verts x ${r.count}`,
)
const tractRows = compareEntries(
  base.tract,
  head.tract,
  (r) => r.nStreamlines.toLocaleString(),
  (a, b) => Number(a.replaceAll(',', '')) - Number(b.replaceAll(',', '')),
)

const counts: Record<Status, number> = {
  OK: 0,
  WARN: 0,
  FAIL: 0,
  FASTER: 0,
  MISSING: 0,
}
for (const r of [...rendererRows, ...computeRows]) counts[r.status]++

const baseGpu = base.env?.gpu
const headGpu = head.env?.gpu
const tilePreamble =
  tileRows.length > 0
    ? `Linear fit (slope ms/tile, intercept ms): ${baseLabel}=${fmtMs(base.sweeps?.tile?.slope)}/${fmtMs(base.sweeps?.tile?.intercept)}, ${headLabel}=${fmtMs(head.sweeps?.tile?.slope)}/${fmtMs(head.sweeps?.tile?.intercept)}`
    : ''

const md = [
  '## NiiVue Benchmark Comparison',
  '',
  `Threshold: warn ≥${warnPct}% slower, fail ≥${failPct}% slower, ` +
    `noise floor ${noiseMs}ms. Comparing wall-time ${metric} (\`stats.${metric}\`).`,
  '',
  `Base GPU: \`${baseGpu?.vendor ?? '?'} / ${baseGpu?.architecture ?? '?'}\``,
  `Head GPU: \`${headGpu?.vendor ?? '?'} / ${headGpu?.architecture ?? '?'}\``,
  '',
  `**Summary**: ${counts.FAIL} FAIL · ${counts.WARN} WARN · ${counts.FASTER} FASTER · ${counts.OK} OK · ${counts.MISSING} MISSING`,
  '',
  renderTable('Renderer scenarios', rendererRows),
  renderTable('Compute scenarios', computeRows),
  renderTable('Tile-count sweep', tileRows, 'Tiles', tilePreamble),
  renderTable('Mesh-size sweep', meshRows, 'Mesh'),
  renderTable('Tract regeneration', tractRows, 'Streamlines'),
  renderBundles(),
]
  .filter((s, i, arr) => !(s === '' && arr[i - 1] === ''))
  .join('\n')

console.log(md)
if (outPath) await writeFile(outPath, md, 'utf8')

process.exit(counts.FAIL > 0 ? 1 : 0)
