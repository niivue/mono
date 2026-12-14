import { fileURLToPath } from 'node:url'
import {
  devImagesPlugin,
  ghPagesRewritePlugin,
} from '@niivue/dev-images/vite-plugin'
import { defineConfig } from 'vite'

// VITE_BASE: the app's own base path (e.g. /mono/demo-uikit/)
// VITE_IMAGES_BASE: where shared dev-images live (e.g. /mono/)
const ghBase = process.env.VITE_BASE ?? ''

const PAGES = [
  'index',
  'components',
  'buttons',
  'volume',
  'subvolume',
  'slide',
  'slide-wsi',
  'standalone',
]

export default defineConfig({
  base: ghBase || '/',
  plugins: [devImagesPlugin(), ghPagesRewritePlugin()],
  server: { port: 8093 },
  build: {
    outDir: 'dist',
    target: 'esnext',
    rolldownOptions: {
      input: Object.fromEntries(
        PAGES.map((p) => [
          p,
          fileURLToPath(new URL(`${p}.html`, import.meta.url)),
        ]),
      ),
    },
  },
})
