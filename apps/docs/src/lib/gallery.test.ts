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
    nodes: [node('slides.html'), node('slides.js')],
    edges: [
      {
        source: node('slides.html').id,
        target: node('slides.js').id,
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
  const slides = files('slides').find((f) => f.name === 'slides.js')?.code
  expect(slides).toContain("'@niivue/niivue/uikit'")
  expect(slides).not.toMatch(/['"](\.\.\/)+src\//)
})
