import { defineConfig } from 'vite'

// VITE_BASE: the app's own base path (e.g. /mono/demo-ext-microscopy/)
export default defineConfig({
  base: process.env.VITE_BASE || '/',
  server: { port: 8095 },
  build: {
    outDir: 'dist',
    target: 'esnext',
    rolldownOptions: { input: ['index.html', 'slide2D.html'] },
  },
})
