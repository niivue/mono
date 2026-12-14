import {
  devImagesPlugin,
  ghPagesRewritePlugin,
} from '@niivue/dev-images/vite-plugin'
import { defineConfig } from 'vite'

// VITE_BASE: the app's own base path (e.g. /mono/demo-ext-save-html/)
// VITE_IMAGES_BASE: where shared dev-images live (e.g. /mono/)
const ghBase = process.env.VITE_BASE ?? ''

export default defineConfig({
  base: ghBase || '/',
  plugins: [devImagesPlugin(), ghPagesRewritePlugin()],
  server: {
    port: 8085,
  },
  build: {
    outDir: 'dist',
    target: 'esnext',
    rolldownOptions: {
      input: 'index.html',
    },
  },
})
