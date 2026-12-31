import { defineConfig } from 'vite'

/**
 * Single classic script (`dist/standalone/niivue.webgl2.iife.js`, global
 * `niivue`) for pages that must inline NiiVue, such as nilearn's HTML reports:
 * the chunks of vite.config.standalone.ts cannot import each other from there.
 */
export default defineConfig({
  publicDir: false,
  build: {
    outDir: 'dist/standalone',
    // Keep the ES modules vite.config.standalone.ts wrote.
    emptyOutDir: false,
    target: 'es2022',
    lib: {
      entry: 'src/index.webgl2.ts',
      formats: ['iife'],
      name: 'niivue',
      fileName: 'niivue.webgl2',
    },
    rolldownOptions: {
      output: { exports: 'named', comments: { legal: true } },
    },
  },
})
