import { defineConfig } from 'vite'

// VITE_BASE: the app's own base path (e.g. /mono/demo-ext-em/)
export default defineConfig({
  base: process.env.VITE_BASE || '/',
  server: { port: 8094 },
  // niimath's worker loads its WASM by URL; pre-bundling breaks it.
  optimizeDeps: { exclude: ['@niivue/niimath'] },
  worker: { format: 'es' },
  build: { outDir: 'dist', target: 'esnext' },
})
