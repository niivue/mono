import { readFileSync } from 'node:fs'
import { extname } from 'node:path'
import { fileURLToPath, URL } from 'node:url'
import type { Plugin } from 'vite'
import { defineConfig, normalizePath } from 'vite'
import dts from 'vite-plugin-dts'

/**
 * Plugin that inlines image assets as base64 data URIs in lib mode.
 *
 * We cannot emit separate asset files and reference them via
 * `new URL('./foo.png', import.meta.url)` because Vite's `optimizeDeps`
 * moves the bundled JS into `.vite/deps/` without copying the
 * referenced assets, breaking runtime asset resolution for downstream
 * consumers. See: https://github.com/niivue/mono/issues/10
 *
 * Fonts and matcaps ship as separate lib entry points (see build.lib.entry
 * below), so inlining them does not bloat the main bundle — only code that
 * actually imports them pays the base64 overhead.
 */
export function inlineImageAssets(): Plugin {
  const MIME: Record<string, string> = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
  }
  return {
    name: 'inline-image-assets',
    enforce: 'pre',
    load(id) {
      const ext = extname(id).toLowerCase()
      const mime = MIME[ext]
      if (!mime) return null
      const base64 = readFileSync(id).toString('base64')
      const dataUrl = `data:${mime};base64,${base64}`
      return `export default ${JSON.stringify(dataUrl)}`
    },
  }
}

/**
 * Rolldown names a shared chunk after one of its modules, which labels the core
 * chunk (the controller and what every entry needs) after an incidental
 * helper. Name it for what it is. Shared with vite.config.standalone.ts.
 */
export const coreChunkFileNames =
  (dir: string) =>
  (chunk: { moduleIds: string[] }): string =>
    chunk.moduleIds.some((id) => id.endsWith('/src/NVControlBase.ts'))
      ? `${dir}core-[hash].js`
      : `${dir}[name]-[hash].js`

// Published declarations reach WebGPU globals (#570), so every exported types
// file references @webgpu/types. Added here, not in source: dts drops a
// reference written above a file's leading import.
const typesEntries = new Set(
  Object.values(
    JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'))
      .exports as Record<string, { types?: string } | string>,
  ).flatMap((e) =>
    typeof e === 'object' && e.types
      ? [normalizePath(fileURLToPath(new URL(e.types, import.meta.url)))]
      : [],
  ),
)

export default defineConfig({
  publicDir: false,
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  plugins: [
    inlineImageAssets(),
    dts({
      tsconfigPath: './tsconfig.json',
      // Keep dist/index.d.ts flat: src imports package.json from outside src.
      entryRoot: 'src',
      exclude: ['**/*.test.ts', 'src/testing/**'],
      pathsToAliases: true,
      beforeWriteFile(filePath, content) {
        // Rewrite any remaining @/ path aliases to relative paths
        const distDir = fileURLToPath(new URL('./dist', import.meta.url))
        const fileDir = filePath.substring(0, filePath.lastIndexOf('/'))
        const srcRelative = fileDir.startsWith(distDir)
          ? fileDir.substring(distDir.length + 1)
          : ''
        const depth = srcRelative ? srcRelative.split('/').length : 0
        const prefix = depth > 0 ? '../'.repeat(depth) : './'
        const webgpuRef = typesEntries.has(filePath)
          ? '/// <reference types="@webgpu/types" preserve="true" />\n'
          : ''
        return {
          content:
            webgpuRef +
            content.replace(
              /from\s+['"]@\/([^'"]+)['"]/g,
              (_match, p) => `from '${prefix}${p}'`,
            ),
        }
      },
    }),
  ],
  build: {
    lib: {
      entry: {
        niivue: fileURLToPath(new URL('./src/index.ts', import.meta.url)),
        'niivue.webgpu': fileURLToPath(
          new URL('./src/index.webgpu.ts', import.meta.url),
        ),
        'niivue.webgl2': fileURLToPath(
          new URL('./src/index.webgl2.ts', import.meta.url),
        ),
        viewport: fileURLToPath(
          new URL(
            './src/control/NVCanvasViewportController.ts',
            import.meta.url,
          ),
        ),
        scene: fileURLToPath(
          new URL('./src/scene/NvSceneController.ts', import.meta.url),
        ),
        uikit: fileURLToPath(new URL('./src/uikit/entry.ts', import.meta.url)),
        'assets/fonts/index': fileURLToPath(
          new URL('./src/assets/fonts/index.ts', import.meta.url),
        ),
        'assets/matcaps/index': fileURLToPath(
          new URL('./src/assets/matcaps/index.ts', import.meta.url),
        ),
      },
      formats: ['es'],
    },
    rolldownOptions: {
      // The scene and uikit entries import '@/index': they load NiiVue from
      // niivue.js, sharing the consumer's copy and leaving the other entries'
      // chunks as is.
      external: [
        '@niivue/uikit',
        'cbor-x',
        'gl-matrix',
        'nifti-reader-js',
        '@/index',
      ],
      output: {
        chunkFileNames: coreChunkFileNames(''),
        paths: { '@/index': './niivue.js' },
      },
    },
  },
})
