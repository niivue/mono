import { readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath, URL } from 'node:url'
import { devImagesPlugin } from '@niivue/dev-images/vite-plugin'
import type { Plugin } from 'vite'
import { defineConfig } from 'vite'

const root = fileURLToPath(new URL('.', import.meta.url))
const examplesDir = resolve(root, 'examples')

// Auto-discover all .html files in examples/
const htmlFiles = readdirSync(examplesDir).filter((f) => f.endsWith('.html'))
const input = Object.fromEntries(
  htmlFiles.map((f) => [f.replace('.html', ''), resolve(examplesDir, f)]),
)

// When VITE_BASE is set (e.g. /mono/) rewrite absolute /volumes/, /meshes/ and
// /signals/ paths inside bundled JS so they resolve correctly on GitHub Pages.
const ghBase = process.env.VITE_BASE ?? ''

function ghPagesRewritePlugin(): Plugin | null {
  if (!ghBase) return null
  return {
    name: 'ghpages-rewrite-asset-urls',
    enforce: 'post',
    renderChunk(code) {
      let out = code
      for (const dir of ['volumes', 'meshes', 'signals']) {
        out = out
          .replaceAll(`"/${dir}/`, `"${ghBase}${dir}/`)
          .replaceAll(`'/${dir}/`, `'${ghBase}${dir}/`)
          .replaceAll(`\`/${dir}/`, `\`${ghBase}${dir}/`)
      }
      return out
    },
  }
}

export default defineConfig({
  base: ghBase || '/',
  // The Pages site root holds the one shared copy of the images; the deploy
  // builds set DEV_IMAGES_EMIT. Plain Vite, so no Nx cache key to update.
  plugins: [
    devImagesPlugin({ emit: process.env.DEV_IMAGES_EMIT === '1' }),
    ghPagesRewritePlugin(),
  ],
  resolve: {
    alias: [
      {
        find: '@',
        replacement: fileURLToPath(new URL('./src', import.meta.url)),
      },
      // Core imports uikit; build it from source, as the dev server does, so
      // no prior uikit build is needed.
      {
        find: /^@niivue\/uikit$/,
        replacement: fileURLToPath(
          new URL('../uikit/src/index.ts', import.meta.url),
        ),
      },
    ],
  },
  // One input per examples/*.html, so this is a code-splitting build. Rollup
  // (Vite 7) rejected the default worker.format 'iife' there; Rolldown accepts
  // it, and 'es' keeps the workers module workers as in dev.
  worker: {
    format: 'es',
  },
  build: {
    // Not dist/: that holds the library build workspace consumers resolve.
    outDir: 'dist-examples',
    rolldownOptions: {
      input,
    },
  },
})
