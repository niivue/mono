#!/usr/bin/env node
// Report dist/ entry sizes and optionally check them against a baseline budget.
//
// Usage:
//   node scripts/report-entry-sizes.js [entries...] [--json [path]]
//   node scripts/report-entry-sizes.js --check [--budget-kb <n>] [--update]

import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'

const args = process.argv.slice(2)
const hasFlag = (name) => args.includes(name)
const argValue = (name, fallback) => {
  const i = args.indexOf(name)
  return i === -1 ? fallback : args[i + 1]
}

const CHECK = hasFlag('--check') || hasFlag('--update')
const UPDATE = hasFlag('--update')
const BUDGET_KB = Number(argValue('--budget-kb', '5'))
const wantJson = hasFlag('--json')
const jsonOut = wantJson
  ? argValue('--json', 'benchmarks/entry-sizes.json') ||
    'benchmarks/entry-sizes.json'
  : null

// Positional entry arguments (skip flags and their values).
const VALUE_FLAGS = new Set(['--json', '--budget-kb'])
const entries = []
for (let i = 0; i < args.length; i++) {
  if (VALUE_FLAGS.has(args[i])) {
    i++
    continue
  }
  if (!args[i].startsWith('--')) entries.push(args[i])
}

// The standalone/ entries are the self-contained build (vite.config.standalone.ts):
// their reachable total is what a bundler-free page fetches before any lazy chunk.
const DEFAULT_ENTRIES = [
  'niivue.js',
  'niivue.webgpu.js',
  'niivue.webgl2.js',
  'standalone/niivue.js',
  'standalone/niivue.webgpu.js',
  'standalone/niivue.webgl2.js',
]
const DIST_DIR = resolve(process.cwd(), 'dist')
const BASELINE_PATH = resolve(
  process.cwd(),
  'benchmarks/baselines/bundle-sizes-baseline.json',
)

const importRe = /(?:import|export)\s*(?:[^'"`]*?from\s*)?["'](\.[^"']+)["']/g

function collectDeps(entryFile) {
  const seen = new Set()
  function walk(filePath) {
    const absPath = resolve(DIST_DIR, filePath)
    if (seen.has(absPath)) return
    seen.add(absPath)
    const code = readFileSync(absPath, 'utf8')
    const baseDir = dirname(absPath)
    // matchAll, not a shared exec loop: the recursive walk would otherwise
    // resume the global regex at the parent's lastIndex and skip imports.
    for (const match of code.matchAll(importRe)) {
      const depAbs = resolve(baseDir, match[1])
      if (depAbs.startsWith(DIST_DIR)) walk(depAbs.slice(DIST_DIR.length + 1))
    }
  }
  walk(entryFile)
  return [...seen]
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`
}

function summarize(entry) {
  const files = collectDeps(entry)
  let totalReachableBytes = 0
  const rows = files
    .map((abs) => {
      const size = statSync(abs).size
      totalReachableBytes += size
      return { file: abs.slice(DIST_DIR.length + 1), size }
    })
    .sort((a, b) => b.size - a.size)
  const entryBytes = readFileSync(resolve(DIST_DIR, entry))
  const gzipBytes = gzipSync(entryBytes).length
  return {
    name: entry,
    totalReachableBytes,
    minBytes: entryBytes.length,
    gzipBytes,
    minKB: entryBytes.length / 1024,
    gzipKB: gzipBytes / 1024,
    chunks: rows.length,
    rows,
  }
}

function toJsonPayload(summaries) {
  return {
    schema: 'niivue-entry-sizes-v1',
    timestamp: new Date().toISOString(),
    entries: summaries.map(({ rows: _rows, ...rest }) => rest),
  }
}

if (CHECK) {
  let baseline = null
  try {
    baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf8'))
  } catch {
    if (!UPDATE) {
      console.error(`No baseline at ${BASELINE_PATH}.`)
      console.error('Run with --update to seed it from the current build.')
      process.exit(2)
    }
  }

  const targetEntries = [
    ...new Set([
      ...(baseline?.entries.map((b) => b.name) ?? []),
      ...DEFAULT_ENTRIES,
    ]),
  ]
  const currentEntries = targetEntries.map(summarize)

  let failed = false
  const budgetBytes = BUDGET_KB * 1024
  console.log(`Budget: +${BUDGET_KB} KiB (totalReachable bytes per entry)\n`)
  for (const cur of currentEntries) {
    const base = baseline?.entries.find((b) => b.name === cur.name)
    if (!base) {
      console.log(
        `  ${cur.name}: new entry (${(cur.totalReachableBytes / 1024).toFixed(1)} KiB)`,
      )
      continue
    }
    const delta = cur.totalReachableBytes - base.totalReachableBytes
    const sign = delta >= 0 ? '+' : ''
    const fmt = `${(cur.totalReachableBytes / 1024).toFixed(1)} KiB (baseline ${(base.totalReachableBytes / 1024).toFixed(1)} KiB, ${sign}${(delta / 1024).toFixed(1)} KiB)`
    if (delta > budgetBytes) {
      console.log(`  FAIL ${cur.name}: ${fmt}`)
      failed = true
    } else {
      console.log(`  ok   ${cur.name}: ${fmt}`)
    }
  }

  if (UPDATE) {
    mkdirSync(dirname(BASELINE_PATH), { recursive: true })
    writeFileSync(
      BASELINE_PATH,
      `${JSON.stringify(toJsonPayload(currentEntries), null, 2)}\n`,
    )
    console.log(`\nBaseline updated: ${BASELINE_PATH}`)
    process.exit(0)
  }

  if (failed) {
    console.error('\nBundle-size check failed. Investigate the growth above.')
    console.error(
      'If the growth is intentional, rerun with --update to refresh the baseline.',
    )
    process.exit(1)
  }
  console.log('\nAll entries within budget.')
  process.exit(0)
}

const targets = entries.length > 0 ? entries : DEFAULT_ENTRIES
const summaries = targets.map(summarize)
for (const s of summaries) {
  console.log(`\nEntry: ${s.name}`)
  console.log(
    `Total reachable JS: ${formatBytes(s.totalReachableBytes)} (${s.totalReachableBytes} bytes)`,
  )
  console.log(
    `Entry file: ${formatBytes(s.minBytes)} min, ${formatBytes(s.gzipBytes)} gzip`,
  )
  console.log(`Chunks: ${s.rows.length}`)
  for (const row of s.rows) {
    console.log(`  - ${row.file}: ${formatBytes(row.size)}`)
  }
}

if (wantJson) {
  const outPath = resolve(process.cwd(), jsonOut)
  mkdirSync(dirname(outPath), { recursive: true })
  writeFileSync(outPath, JSON.stringify(toJsonPayload(summaries), null, 2))
  console.log(`\nWrote ${jsonOut}`)
}
