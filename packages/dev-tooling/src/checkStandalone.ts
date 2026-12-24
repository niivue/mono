/**
 * Shared scan for standalone ES module builds (a folder loaded from a
 * `<script type="module">` with no bundler): every relative import must
 * resolve inside the folder, and nothing may locate an asset through
 * `import.meta.url`. Bare specifiers are errors unless `bareError` allows
 * them. Imports are read with Bun's parser, not a regex, so minified code and
 * string literals cannot fool it.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'

export interface StandaloneScan {
  /** Every emitted .js file, relative to the folder. */
  files: string[]
  imports: number
  /** Static relative imports per file, relative to the folder. */
  staticDeps: Map<string, string[]>
  /** Bare specifiers per file. */
  bare: Map<string, Set<string>>
  errors: string[]
}

const listJs = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const abs = join(dir, name)
    if (statSync(abs).isDirectory()) return listJs(abs)
    return name.endsWith('.js') ? [abs] : []
  })

/** Exits non-zero when `dir` is missing. `bareError` returns a message for a disallowed bare import. */
export function scanStandalone(
  dir: string,
  bareError: (spec: string, kind: string) => string | undefined = (
    spec,
    kind,
  ) => `non-relative ${kind} "${spec}"`,
): StandaloneScan {
  if (!existsSync(dir)) {
    console.error(`[standalone] FAIL: ${dir} does not exist; build it first.`)
    process.exit(1)
  }
  const transpiler = new Bun.Transpiler({ loader: 'js' })
  const scan: StandaloneScan = {
    files: [],
    imports: 0,
    staticDeps: new Map(),
    bare: new Map(),
    errors: [],
  }
  for (const abs of listJs(dir)) {
    const rel = relative(dir, abs)
    const code = readFileSync(abs, 'utf8')
    const deps: string[] = []
    for (const imp of transpiler.scanImports(code)) {
      scan.imports++
      const spec = imp.path
      if (!spec.startsWith('./') && !spec.startsWith('../')) {
        const err = bareError(spec, imp.kind)
        if (err) scan.errors.push(`${rel}: ${err}`)
        scan.bare.set(rel, (scan.bare.get(rel) ?? new Set()).add(spec))
        continue
      }
      const target = resolve(dirname(abs), spec)
      if (!target.startsWith(dir + sep) || !existsSync(target))
        scan.errors.push(
          `${rel}: import "${spec}" does not resolve inside the folder`,
        )
      else if (imp.kind === 'import-statement') deps.push(relative(dir, target))
    }
    scan.files.push(rel)
    scan.staticDeps.set(rel, deps)
    if (code.includes('import.meta.url'))
      scan.errors.push(`${rel}: references import.meta.url`)
  }
  return scan
}

/** `entry` and every file it reaches through static imports. */
export function staticClosure(scan: StandaloneScan, entry: string): string[] {
  const seen = new Set<string>()
  const walk = (f: string): void => {
    if (seen.has(f)) return
    seen.add(f)
    for (const d of scan.staticDeps.get(f) ?? []) walk(d)
  }
  walk(entry)
  return [...seen]
}

/** Prints `errors` and exits non-zero when there are any. */
export function failOnErrors(errors: string[]): void {
  if (errors.length === 0) return
  console.error(`[standalone] FAIL: ${errors.length} problem(s):`)
  for (const e of errors) console.error(`  - ${e}`)
  process.exit(1)
}
