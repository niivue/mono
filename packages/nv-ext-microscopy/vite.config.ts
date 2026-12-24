import { defineConfig } from 'vite'
import dts from 'vite-plugin-dts'

export default defineConfig({
  plugins: [
    dts({
      tsconfigPath: './tsconfig.json',
      exclude: ['src/**/*.test.ts', 'src/testing/**'],
    }),
  ],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    lib: {
      entry: { 'nv-ext-microscopy': 'src/index.ts', czi: 'src/czi.ts' },
      formats: ['es'],
    },
    rolldownOptions: {
      output: { comments: { legal: true } }, // the licence of jxrWasm.ts
      external: ['@niivue/dcm2niix', '@niivue/niivue', 'zstddec'],
    },
  },
})
