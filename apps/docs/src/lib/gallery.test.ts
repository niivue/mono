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
