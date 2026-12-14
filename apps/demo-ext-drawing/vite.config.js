import { fileURLToPath } from 'node:url'
import {
  devImagesPlugin,
  ghPagesRewritePlugin,
} from '@niivue/dev-images/vite-plugin'
import { defineConfig } from 'vite'

// VITE_BASE: the app's own base path (e.g. /mono/demo-ext-drawing/)
// VITE_IMAGES_BASE: where shared dev-images live (e.g. /mono/)
const ghBase = process.env.VITE_BASE ?? ''

export default defineConfig({
  base: ghBase || '/',
  plugins: [devImagesPlugin(), ghPagesRewritePlugin()],
  server: {
    port: 8082,
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    },
  },
  build: {
    outDir: 'dist',
    target: 'esnext',
    rolldownOptions: {
      input: {
        drawing: fileURLToPath(new URL('drawing.html', import.meta.url)),
        magicWand: fileURLToPath(new URL('magic-wand.html', import.meta.url)),
      },
    },
  },
})
