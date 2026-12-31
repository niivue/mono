/**
 * Verifies the self-contained ES module build in dist/standalone/: copied
 * anywhere and loaded with no bundler or import map, so every import must be
 * relative and resolve inside the folder, and nothing may use
 * `import.meta.url` (fonts and matcaps are inlined as data URIs).
 *
 * Runs as the last step of `bun run build`; exits non-zero on any violation.
 */
import { existsSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  failOnErrors,
  scanStandalone,
} from '@niivue/dev-tooling/check-standalone'

const DIR = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../dist/standalone',
)
const REQUIRED_ENTRIES = [
  'niivue.js',
  'niivue.webgl2.js',
  'niivue.webgpu.js',
  'niivue.webgl2.iife.js',
  'viewport.js',
  'assets/fonts/index.js',
  'assets/matcaps/index.js',
]

const scan = scanStandalone(DIR)
for (const entry of REQUIRED_ENTRIES)
  if (!existsSync(join(DIR, entry))) scan.errors.push(`missing entry ${entry}`)
failOnErrors(scan.errors)

const totalBytes = scan.files.reduce(
  (n, f) => n + statSync(join(DIR, f)).size,
  0,
)
console.log(
  `[standalone] ok: ${scan.files.length} files, ${scan.imports} imports, all relative and resolvable (${(totalBytes / 1024 / 1024).toFixed(2)} MiB total)`,
)
