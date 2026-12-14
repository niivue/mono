import { describe, expect, test } from 'bun:test'

// The three hand-maintained entry points drift silently: a symbol added to
// src/index.ts alone still typechecks, still builds, and still lands in
// dist/index.d.ts. It fails only downstream, for someone importing it from
// '@niivue/niivue/webgl2'. Four exports were missed across three PRs that way.
// The policy these tests encode is written up in AGENTS.md, "Entry points and
// public exports".

const ENTRY = {
  root: 'index.ts',
  webgl2: 'index.webgl2.ts',
  webgpu: 'index.webgpu.ts',
} as const

const read = async (file: string): Promise<string> =>
  await Bun.file(`${import.meta.dir}/${file}`).text()

// Exported names from every `export [type] { ... } from '...'` re-export,
// following `export * from './...'` and resolving `as` aliases.
async function exportedNames(file: string): Promise<Set<string>> {
  const source = await read(file)
  const names = new Set<string>()
  const star = /export[ \t]+\*[ \t]+from[ \t]+['"]\.\/([^'"]+)['"]/g
  for (const match of source.matchAll(star)) {
    const target = match[1].endsWith('.ts') ? match[1] : `${match[1]}.ts`
    for (const n of await exportedNames(target)) names.add(n)
  }
  const block = /export[ \t]+(?:type[ \t]+)?\{([^}]*)\}[ \t]*from/g
  for (const match of source.matchAll(block)) {
    for (const spec of match[1].split(',')) {
      const name = spec
        .replace(/^\s*type\s+/, '')
        .split(' as ')
        .pop()
        ?.trim()
      if (name) names.add(name)
    }
  }
  return names
}

const sorted = (values: Iterable<string>): string[] => [...values].sort()

describe('entry points', () => {
  test('the backend entries differ only by their own slide renderer', async () => {
    const webgl2 = await exportedNames(ENTRY.webgl2)
    const webgpu = await exportedNames(ENTRY.webgpu)
    expect(sorted([...webgl2].filter((n) => !webgpu.has(n)))).toEqual([
      'SlideRenderer',
    ])
    expect(sorted([...webgpu].filter((n) => !webgl2.has(n)))).toEqual([
      'SlideRendererGPU',
    ])
  })

  test('createSlideView is bound to the backends of each entry', async () => {
    const from = async (file: string) =>
      /export \{ createSlideView \} from '\.\/slide\/(\w+)'/.exec(
        await read(file),
      )?.[1]
    expect(await from(ENTRY.root)).toBe('slideViewBoth')
    expect(await from(ENTRY.webgl2)).toBe('slideViewWebGL2')
    expect(await from(ENTRY.webgpu)).toBe('slideViewWebGPU')
  })

  test('the backend entries export nothing the universal entry lacks', async () => {
    const root = await exportedNames(ENTRY.root)
    for (const file of [ENTRY.webgl2, ENTRY.webgpu]) {
      const names = await exportedNames(file)
      // A symbol here but not in root means the universal build cannot reach
      // its own feature.
      expect(sorted([...names].filter((n) => !root.has(n)))).toEqual([])
    }
  })

  test('only the opposite backend slide renderer is root-only', async () => {
    const root = await exportedNames(ENTRY.root)
    for (const [file, ownRenderer] of [
      [ENTRY.webgl2, 'SlideRendererGPU'],
      [ENTRY.webgpu, 'SlideRenderer'],
    ] as const) {
      const names = await exportedNames(file)
      const missing = sorted([...root].filter((n) => !names.has(n)))
      expect(missing).toEqual([ownRenderer])
    }
  })

  test('every event detail type NVEvents declares is exported', async () => {
    const events = await read('NVEvents.ts')
    const declared = sorted(
      [...events.matchAll(/export (?:interface|type) (\w*Detail)\b/g)].map(
        (m) => m[1],
      ),
    )
    expect(declared.length).toBeGreaterThan(0)
    const root = await exportedNames(ENTRY.root)
    // NVEventMap names these in its public signature, so a consumer that reads
    // an event's detail has to be able to name the type too.
    expect(declared.filter((n) => !root.has(n))).toEqual([])
  })

  test('only src/scene and src/uikit import @/index, and nothing imports them', async () => {
    // vite.config.lib.ts externalizes '@/index' to ./niivue.js for these
    // subpath entries; anywhere else it would make an entry import itself. And
    // the subpaths must stay out of the root entries' graph.
    const offenders: string[] = []
    for await (const file of new Bun.Glob('**/*.ts').scan(import.meta.dir)) {
      if (file.endsWith('.test.ts')) continue
      const source = await read(file)
      const subpath = /^(scene|uikit)\//.exec(file)?.[1]
      if (
        (!subpath &&
          /(?:from\s*|import\s*\(\s*)['"]@\/index['"]/.test(source)) ||
        [
          ...source.matchAll(
            /(?:from\s*|import\s*\(\s*)['"](?:@|\.\.?)\/(?:\.\.\/)*(scene|uikit)\//g,
          ),
        ].some((m) => m[1] !== subpath)
      )
        offenders.push(file)
    }
    expect(offenders).toEqual([])
  })
})
