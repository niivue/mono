/**
 * Verifies the standalone build in dist/standalone/ (vite.config.standalone.ts),
 * as packages/niivue/scripts/check-standalone.ts does for core:
 *
 *   1. every import is relative and resolves inside the folder, except
 *      `@niivue/niivue` (the page maps it onto core's standalone build) and
 *      the optional `@niivue/dcm2niix`, which only /dicom and /tiff (JPEG
 *      2000 tiles) may reach, and only through a dynamic import. A dynamic
 *      import of `node:worker_threads` is allowed: zarrita-rs's Node-only worker
 *      branch, which the minifier inlines (browsers never run it);
 *   2. nothing locates an asset through `import.meta.url`;
 *   3. each entry's static imports stay within its format: /tiff loads no
 *      zarrita-rs code, /zarr and /dicom load no geotiff-rs code, /url
 *      and /open neither.
 *
 * Prints what each entry loads before any lazy chunk. Exits non-zero on any
 * violation. Run after `vite build -c vite.config.standalone.ts`.
 */
import { readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  failOnErrors,
  scanStandalone,
  staticClosure,
} from '@niivue/dev-tooling/check-standalone'

const DIR = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../dist/standalone',
)
const ENTRIES = ['tiff.js', 'dicom.js', 'zarr.js', 'url.js', 'open.js']
const CORE = '@niivue/niivue'
const DCM2NIIX = '@niivue/dcm2niix'
const DCM2NIIX_ENTRIES = ['dicom.js', 'tiff.js']
const NODE_WORKER = 'node:worker_threads'
// Text only a format's own dependency contains (zarrita-rs's Zarr v3 metadata
// key; geotiff-rs's TIFF tag table).
const MARKERS: Record<string, string> = {
  'zarrita-rs': 'zarr_format',
  'geotiff-rs': 'StripByteCounts',
}
const FORBIDDEN: Record<string, string[]> = {
  'tiff.js': ['zarrita-rs'],
  'dicom.js': ['zarrita-rs', 'geotiff-rs'],
  'zarr.js': ['geotiff-rs'],
  'url.js': ['zarrita-rs', 'geotiff-rs'],
  // Every format behind a dynamic import.
  'open.js': ['zarrita-rs', 'geotiff-rs'],
}

const scan = scanStandalone(DIR, (spec, kind) => {
  if (spec === DCM2NIIX)
    return kind === 'dynamic-import'
      ? undefined
      : `${kind} of optional ${DCM2NIIX}`
  const nodeOnly = spec === NODE_WORKER && kind === 'dynamic-import'
  return spec === CORE || nodeOnly ? undefined : `bare ${kind} "${spec}"`
})
const { errors } = scan

for (const entry of ENTRIES) {
  if (!scan.staticDeps.has(entry)) {
    errors.push(`missing entry ${entry}`)
    continue
  }
  const files = staticClosure(scan, entry)
  const text = files.map((f) => readFileSync(join(DIR, f), 'utf8')).join('\n')
  for (const dep of FORBIDDEN[entry]) {
    if (text.includes(MARKERS[dep]))
      errors.push(`${entry} statically loads ${dep} code`)
  }
  for (const f of files) {
    if (!DCM2NIIX_ENTRIES.includes(entry) && scan.bare.get(f)?.has(DCM2NIIX))
      errors.push(`${entry} reaches ${DCM2NIIX} through ${f}`)
  }
  const kb = files.reduce((n, f) => n + statSync(join(DIR, f)).size, 0) / 1024
  console.log(
    `[standalone] ${entry}: ${files.length} file(s), ${kb.toFixed(1)} KiB before lazy chunks`,
  )
}

failOnErrors(errors)
console.log(
  `[standalone] ok: only ${CORE} and ${DCM2NIIX} (dicom, tiff; lazy) are bare`,
)
