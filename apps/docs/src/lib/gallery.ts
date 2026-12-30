// Builds the gallery from packages/niivue/examples: the section cards in
// examples/index.html give the order, grouping and link text, and the
// repository knowledge graph (nx-tools/repo-graph.ts) gives each page's
// summary and the scripts it loads. The demo apps listed on the Pages site's
// own index (.github/pages/index.html) follow, under that page's headings,
// then the ipyniivue notebooks.
import { spawnSync } from 'node:child_process'
import { existsSync, globSync, readFileSync } from 'node:fs'
import path from 'node:path'

export const EXAMPLES_DIR = 'packages/niivue/examples'
export const PAGES_INDEX = '.github/pages/index.html'
export const NOTEBOOKS_DIR = 'packages/ipyniivue/examples'

// Pages left out of the gallery.
const HIDDEN = new Set<string>()

// `path`: the repository file the code comes from.
type GalleryFile = { name: string; path: string; code: string }

export type GalleryExample = {
  /** The header tab, and URL folder, that lists it. */
  tab: 'gallery' | 'notebooks'
  slug: string
  title: string
  section: string
  summary: string
  /** Page path relative to the examples site, e.g. `examples/vox.clip.html`.
   * Empty for a notebook, which has no live page. */
  page: string
  /** The page's HTML file, or the notebook, in the repository. */
  source: string
  files: GalleryFile[]
}

type GraphNode = { id: string; kind: string; path?: string; summary?: string }
type GraphEdge = { source: string; target: string; kind: string }
type Graph = { nodes: GraphNode[]; edges: GraphEdge[] }

export function buildGraph(repoRoot: string): Graph {
  const run = spawnSync('bun', ['run', 'graph:build'], {
    cwd: repoRoot,
    encoding: 'utf8',
  })
  if (run.status !== 0) {
    throw new Error(`graph:build failed:\n${run.stderr || run.stdout}`)
  }
  return JSON.parse(
    readFileSync(path.join(repoRoot, '.repo-graph/graph.json'), 'utf8'),
  )
}

/** Section title and `./page.html` links, in index.html order. */
function readSections(
  indexHtml: string,
): { section: string; page: string; title: string }[] {
  const out: { section: string; page: string; title: string }[] = []
  for (const card of indexHtml.matchAll(
    /<section class="card">([\s\S]*?)<\/section>/g,
  )) {
    const section = card[1].match(/<h1>([^<]+)<\/h1>/)?.[1].trim() ?? ''
    for (const link of card[1].matchAll(
      /<a href="\.\/([^"?]+\.html(?:\?[^"]*)?)"[^>]*>([\s\S]*?)<\/a>/g,
    )) {
      out.push({ section, page: link[1], title: plainText(link[2]) })
    }
  }
  return out
}

// Link text may hold markup (<code>perfFrame</code>) and line breaks.
function plainText(html: string): string {
  return html
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

// `vox.clip.html` -> `vox-clip`, `dandi-demo/index.html` -> `dandi-demo`.
function slugify(page: string): string {
  return page.replace(/(\/index)?\.html/, '').replace(/[^a-zA-Z0-9-]+/g, '-')
}

// Library sources the examples import through Vite, and the published
// entry (package.json exports) a reader would use instead.
const PUBLIC_ENTRIES: [RegExp, string][] = [
  [/src\/index\.ts$/, '@niivue/niivue'],
  [/src\/index\.(webgpu|webgl2)\.ts$/, '@niivue/niivue/$1'],
  [/src\/NVConstants\.ts$/, '@niivue/niivue'],
  [/src\/uikit\/entry\.ts$/, '@niivue/niivue/uikit'],
  [/src\/assets\/(fonts|matcaps)(\/index\.ts)?$/, '@niivue/niivue/assets/$1'],
]

function asPackageImports(code: string): string {
  const out = code.replace(
    /(['"])((?:\.\.\/)+src\/[^'"]+)\1/g,
    (m, _q, spec: string) => {
      const hit = PUBLIC_ENTRIES.find(([re]) => re.test(spec))
      return hit ? `'${spec.replace(/^.*?(?=src\/)/, '').replace(...hit)}'` : m
    },
  )
  return /(['"])(?:\.\.\/)+src\//.test(out)
    ? `// Imports NiiVue internals (../src/): runs only from a checkout of the\n// niivue/mono repository.\n${out}`
    : out
}

function inlineModuleScripts(html: string): string {
  return [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)]
    .filter((m) => !/\bsrc=/.test(m[1]) && m[2].trim())
    .map((m) => dedent(m[2]))
    .join('\n\n')
}

function dedent(code: string): string {
  const lines = code.replace(/^\n+|\s+$/g, '').split('\n')
  const indent = Math.min(
    ...lines
      .filter((l) => l.trim())
      .map((l) => l.match(/^ */)?.[0].length ?? 0),
  )
  return lines.map((l) => l.slice(indent)).join('\n')
}

// Local files the entries load, transitively: entries first, then each file's
// imports under `root` in sorted order, depth-first, each once. Vite
// `import.meta.glob('./literal/*.js')` matches count as imports.
function localSources(
  repoRoot: string,
  entries: string[],
  imports: Map<string, string[]>,
  nodes: Map<string, GraphNode>,
  root: string,
): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  const visit = (p: string) => {
    if (seen.has(p)) return
    seen.add(p)
    out.push(p)
    const globbed = [
      ...readFileSync(path.join(repoRoot, p), 'utf8').matchAll(
        /import\.meta\.glob\(\s*(['"])(\.{1,2}\/[^'"]+)\1/g,
      ),
    ].flatMap((m) =>
      globSync(path.join(path.dirname(p), m[2]), { cwd: repoRoot }),
    )
    const imported = (imports.get(`file:${p}`) ?? []).map(
      (t) => nodes.get(t)?.path,
    )
    for (const q of [...new Set([...imported, ...globbed])].sort()) {
      if (q?.startsWith(root)) visit(q)
    }
  }
  for (const p of entries) visit(p)
  return out
}

// Page titles mostly read "NiiVue - Basic"; keep only what adds to the link text.
function cleanSummary(summary: string | undefined, title: string): string {
  const s = (summary ?? '').replace(/^NiiVue\s*[-:\u2014]?\s*/i, '').trim()
  return s && s.toLowerCase() !== title.toLowerCase() ? s : ''
}

export function collectGallery(
  repoRoot: string,
  graph: Graph,
): GalleryExample[] {
  const dir = path.join(repoRoot, EXAMPLES_DIR)
  const nodes = new Map(graph.nodes.map((n) => [n.id, n]))
  const imports = new Map<string, string[]>()
  for (const e of graph.edges) {
    if (e.kind !== 'imports') continue
    imports.set(e.source, [...(imports.get(e.source) ?? []), e.target])
  }
  const seen = new Set<string>()
  const examples: GalleryExample[] = []
  for (const { section, page, title } of readSections(
    readFileSync(path.join(dir, 'index.html'), 'utf8'),
  )) {
    if (seen.has(page) || HIDDEN.has(page)) continue
    seen.add(page)
    // A query string picks a variant of one page (cinematic.html?sample=...).
    const [file, query] = page.split('?')
    const id = `file:${EXAMPLES_DIR}/${file}`
    const node = nodes.get(id)
    const html = readFileSync(path.join(dir, file), 'utf8')
    const files: GalleryFile[] = []
    const inline = inlineModuleScripts(html)
    if (inline)
      files.push({
        name: file,
        path: `${EXAMPLES_DIR}/${file}`,
        code: asPackageImports(inline),
      })
    // Scripts the page loads, and their helpers, that live beside it (not
    // the library itself).
    const source = `${EXAMPLES_DIR}/${file}`
    const local = localSources(
      repoRoot,
      [source],
      imports,
      nodes,
      `${EXAMPLES_DIR}/`,
    )
    for (const p of local.slice(1)) {
      files.push({
        name: path.relative(EXAMPLES_DIR, p),
        path: p,
        code: asPackageImports(readFileSync(path.join(repoRoot, p), 'utf8')),
      })
    }
    examples.push({
      tab: 'gallery',
      slug: slugify(
        [file, query?.replace(/^[^=]*=/, '')].filter(Boolean).join('-'),
      ),
      title,
      section,
      summary: cleanSummary(node?.summary, title),
      page: `examples/${page}`,
      source,
      files,
    })
  }
  return groupSingletons([
    ...examples,
    ...collectApps(repoRoot, nodes, imports),
    ...collectNotebooks(repoRoot),
  ])
}

type NotebookCell = { cell_type: string; source: string | string[] }

// One entry per notebook: the first cell gives the title and summary, and each
// code cell is listed under the heading above it. The Colab setup is left out.
export function collectNotebooks(repoRoot: string): GalleryExample[] {
  return globSync(`${NOTEBOOKS_DIR}/*.ipynb`, { cwd: repoRoot })
    .sort()
    .map((source) => {
      const { cells } = JSON.parse(
        readFileSync(path.join(repoRoot, source), 'utf8'),
      ) as { cells: NotebookCell[] }
      const stem = path.basename(source, '.ipynb')
      const files: GalleryFile[] = []
      let title = stem
      let summary = ''
      let heading = `${stem}.ipynb`
      for (const [i, cell] of cells.entries()) {
        const text = [cell.source].flat().join('')
        if (cell.cell_type === 'markdown') {
          const [first, ...rest] = text.split('\n\n')
          const name = first.match(/^#+ (.*)/)?.[1]
          if (i === 0) {
            title = name ?? stem
            summary = plainText(rest[0] ?? '')
              .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
              .replace(/[`*]/g, '')
          } else if (name) heading = name
        } else if (!text.includes('google.colab'))
          files.push({ name: heading, path: source, code: text })
      }
      return {
        tab: 'notebooks',
        slug: `python-${stem.replace(/^\d+_/, '').replaceAll('_', '-')}`,
        title,
        section: 'Python notebooks',
        summary,
        page: '',
        source,
        files,
      }
    })
}

// A section with one example becomes part of a final 'Other' section.
// Slugs name the pages and thumbnails, so a repeat would hide an entry.
function groupSingletons(all: GalleryExample[]): GalleryExample[] {
  const slugs = new Set<string>()
  for (const { slug } of all) {
    if (slugs.has(slug)) throw new Error(`Duplicate gallery slug: ${slug}`)
    slugs.add(slug)
  }
  const counts = new Map<string, number>()
  for (const e of all) counts.set(e.section, (counts.get(e.section) ?? 0) + 1)
  const lone = (e: GalleryExample) => counts.get(e.section) === 1
  return [
    ...all.filter((e) => !lone(e)),
    ...all.filter(lone).map((e) => {
      // Keep the lost heading when the title alone is vague ('Minimal').
      const word = e.section.split(' ')[0].toLowerCase()
      const title = e.title.toLowerCase().includes(word)
        ? e.title
        : `${e.title} (${e.section})`
      return { ...e, title, section: 'Other' }
    }),
  ]
}

// Pages-index headings as gallery sections; DANDI joins the examples'
// own Streaming section.
const APP_SECTIONS: Record<string, string> = {
  'Streaming Demos': 'Streaming',
  'Web Component Demos': 'Web Components',
  'Extension Demos': 'Extensions',
}

// demo-kit is private to the workspace: list its UI helpers as a local file.
function withDemoKit(repoRoot: string, files: GalleryFile[]): GalleryFile[] {
  const spec = /(['"])@niivue\/demo-kit\/ui\1/g
  const name = 'demo-kit-ui.ts'
  const out = files.map((f) => {
    const up = path.relative(path.dirname(f.name), '.')
    return { ...f, code: f.code.replace(spec, `'${up || '.'}/${name}'`) }
  })
  if (out.every((f, i) => f.code === files[i].code)) return files
  const source = 'packages/demo-kit/src/ui.ts'
  const code = readFileSync(path.join(repoRoot, source), 'utf8')
  return [...out, { name, path: source, code }]
}

// Demo apps from the Pages index: each <h1> heads a list of links to built
// app pages (`<app>/<page>.html`, built from apps/<app>/<page>.html). Links
// into examples/ are already in the gallery.
function collectApps(
  repoRoot: string,
  nodes: Map<string, GraphNode>,
  imports: Map<string, string[]>,
): GalleryExample[] {
  const html = readFileSync(path.join(repoRoot, PAGES_INDEX), 'utf8')
  const apps: GalleryExample[] = []
  for (const block of html.split(/<h1>/).slice(1)) {
    const heading = block.slice(0, block.indexOf('</h1>')).trim()
    const section = APP_SECTIONS[heading] ?? heading
    for (const li of block.matchAll(
      /<a\s+href="\.\/([^"]+\.html)"[^>]*>([\s\S]*?)<\/a\s*>([\s\S]*?)<\/li>/g,
    )) {
      const page = li[1]
      if (page.startsWith('examples/')) continue
      const source = `apps/${page}`
      if (!existsSync(path.join(repoRoot, source)))
        throw new Error(`${PAGES_INDEX} links a missing page: ${page}`)
      const pageHtml = readFileSync(path.join(repoRoot, source), 'utf8')
      const script = pageHtml.match(
        /<script\b[^>]*\bsrc="\/?([^"]+\.[jt]s)"/,
      )?.[1]
      const appDir = path.dirname(source)
      const scriptPath = script && path.join(appDir, script)
      const inline = inlineModuleScripts(pageHtml)
      const pageFile = inline
        ? [{ name: path.basename(page), path: source, code: inline }]
        : []
      // The app's own sources the page loads, transitively.
      const files = localSources(
        repoRoot,
        [scriptPath || source],
        imports,
        nodes,
        `${source.split('/').slice(0, 2).join('/')}/`,
      )
        .slice(scriptPath ? 0 : 1)
        .map((p) => ({
          name: path.relative(appDir, p),
          path: p,
          code: readFileSync(path.join(repoRoot, p), 'utf8'),
        }))
      const title = plainText(li[2])
      apps.push({
        tab: 'gallery',
        slug: slugify(page),
        title,
        section,
        summary:
          plainText(li[3]).replace(/^\u2014\s*/, '') ||
          cleanSummary(nodes.get(`file:${source}`)?.summary, title),
        page,
        source,
        // The entry script first, whether external or inline.
        files: withDemoKit(
          repoRoot,
          scriptPath ? [...files, ...pageFile] : [...pageFile, ...files],
        ),
      })
    }
  }
  return apps
}
