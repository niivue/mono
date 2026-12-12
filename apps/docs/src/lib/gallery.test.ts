import { expect, test } from 'bun:test'
import { readdirSync } from 'node:fs'
import path from 'node:path'
import { collectGallery } from './gallery'

// A missing thumbnail leaves a dark gallery card. Capture one with
// `bunx nx screenshots docs-site -- <slug>` (see README.md).
test('the gallery thumbnails match the demos', () => {
  const siteDir = path.resolve(import.meta.dir, '../..')
  const repoRoot = path.resolve(siteDir, '../..')
  // Slugs come from the index pages; the graph only adds summaries and code.
  const demos = collectGallery(repoRoot, { nodes: [], edges: [] })
  const thumbnails = readdirSync(
    path.join(siteDir, 'public/img/gallery'),
  ).filter((name) => name.endsWith('.webp')) // not Finder's .DS_Store
  expect(thumbnails.sort()).toEqual(demos.map((d) => `${d.slug}.webp`).sort())
})

test('a listing shows globbed modules and public import paths', () => {
  const repoRoot = path.resolve(import.meta.dir, '../../../..')
  const ex = 'packages/niivue/examples'
  const node = (f: string) => ({
    id: `file:${ex}/${f}`,
    kind: 'file',
    path: `${ex}/${f}`,
  })
  const demos = collectGallery(repoRoot, {
    nodes: [node('slide3d.html'), node('slide3d.js'), node('ui.js')],
    edges: [
      {
        source: node('slide3d.html').id,
        target: node('slide3d.js').id,
        kind: 'imports',
      },
      {
        source: node('slide3d.js').id,
        target: node('ui.js').id,
        kind: 'imports',
      },
    ],
  })
  const files = (slug: string) =>
    demos.find((d) => d.slug === slug)?.files ?? []
  // components.js mounts its modules through import.meta.glob.
  expect(files('demo-uikit-components').map((f) => f.name)).toContain(
    'components/button.js',
  )
  // An inline script beside the entry, and the private demo-kit as a local file.
  const slides = files('demo-ext-tile-slides')
  expect(slides.map((f) => f.name)).toEqual([
    'src/slides.js',
    'slides.html',
    'demo-kit-ui.ts',
  ])
  expect(slides[0].code).toContain("from '../demo-kit-ui.ts'")
  // slide3d.js and the ui.js helper it imports, with ../src/ as the package.
  const slide3d = files('slide3d')
  expect(slide3d.map((f) => f.name)).toContain('ui.js')
  const code = slide3d.find((f) => f.name === 'slide3d.js')?.code
  expect(code).toContain("from '@niivue/niivue'")
  expect(code).not.toMatch(/['"](\.\.\/)+src\//)
})
