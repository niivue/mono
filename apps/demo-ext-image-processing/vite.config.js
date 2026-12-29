import { fileURLToPath } from 'node:url'
import {
  devImagesPlugin,
  ghPagesRewritePlugin,
} from '@niivue/dev-images/vite-plugin'
import { defineConfig } from 'vite'

// VITE_BASE: the app's own base path (e.g. /mono/demo-ext-image-processing/)
// VITE_IMAGES_BASE: where shared dev-images live (e.g. /mono/)
const ghBase = process.env.VITE_BASE ?? ''

export default defineConfig({
  base: ghBase || '/',
  // niimath's worker loads its WASM by URL; pre-bundling breaks it.
  optimizeDeps: { exclude: ['@niivue/niimath'] },
  plugins: [devImagesPlugin(), ghPagesRewritePlugin()],
  server: {
    port: 8081,
  },
  build: {
    outDir: 'dist',
    target: 'esnext',
    rolldownOptions: {
      input: {
        imgproc: fileURLToPath(new URL('imgproc.html', import.meta.url)),
        register: fileURLToPath(new URL('register.html', import.meta.url)),
      },
    },
  },
})
