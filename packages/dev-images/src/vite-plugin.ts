import fs from 'node:fs'
import { dirname, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Connect, Plugin, PreviewServer, ViteDevServer } from 'vite'
import { SYNTHETIC_ZARR_ROOT, syntheticZarrFile } from './syntheticZarr.ts'

const __dirname = dirname(fileURLToPath(import.meta.url))
const imagesDir = resolve(__dirname, '../images')

/**
 * Recursively collect all files in a directory, returning paths relative to the base.
 */
function walkDir(dir: string, base: string): string[] {
  const results: string[] = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    // Skip dotfiles (e.g. macOS .DS_Store) so they are neither served nor
    // emitted into build output.
    if (entry.name.startsWith('.')) continue
    const full = resolve(dir, entry.name)
    if (entry.isDirectory()) {
      results.push(...walkDir(full, base))
    } else {
      results.push(relative(base, full))
    }
  }
  return results
}

const serveImage: Connect.NextHandleFunction = (req, res, next) => {
  if (!req.url || req.url === '/') return next()

  if (req.url.startsWith(SYNTHETIC_ZARR_ROOT)) {
    const path = req.url.split('?')[0].slice(SYNTHETIC_ZARR_ROOT.length)
    const body = syntheticZarrFile(path)
    if (!body) {
      res.statusCode = 404
      res.end()
      return
    }
    res.setHeader('Content-Length', body.byteLength)
    res.setHeader('Content-Type', 'application/octet-stream')
    res.end(body)
    return
  }

  const urlPath = req.url.split('?')[0].replace(/^\//, '')
  const filePath = resolve(imagesDir, urlPath)

  // Prevent path traversal
  if (!filePath.startsWith(imagesDir + sep)) return next()

  let stat: fs.Stats
  try {
    stat = fs.statSync(filePath)
  } catch {
    return next()
  }
  if (!stat.isFile()) return next()
  res.setHeader('Content-Length', stat.size)
  res.setHeader('Content-Type', 'application/octet-stream')
  fs.createReadStream(filePath).pipe(res)
}

// Also under a non-root base: pages request `${base}volumes/...`, and these
// middlewares run before Vite strips the base.
function mountImages({ config, middlewares }: ViteDevServer | PreviewServer) {
  middlewares.use(serveImage)
  if (config.base !== '/') middlewares.use(config.base, serveImage)
}

export interface GhPagesRewriteOptions {
  /** Base URL prefix (e.g. `'/mono/'`). Defaults to `VITE_IMAGES_BASE ?? VITE_BASE ?? ''`. */
  base?: string
  /** Leading asset directories to rewrite (default `['volumes', 'meshes']`). */
  dirs?: readonly string[]
}

/**
 * Rewrite absolute `/volumes/`, `/meshes/`, etc. literals inside bundled JS
 * chunks to `${base}<dir>/` when deployed under a non-root base path.
 */
export function ghPagesRewritePlugin(
  options?: GhPagesRewriteOptions,
): Plugin | null {
  const base =
    options?.base ?? process.env.VITE_IMAGES_BASE ?? process.env.VITE_BASE ?? ''
  if (!base) return null
  const dirs = options?.dirs ?? ['volumes', 'meshes']
  return {
    name: 'ghpages-rewrite-asset-urls',
    enforce: 'post',
    renderChunk(code) {
      let out = code
      for (const dir of dirs) {
        out = out
          .replaceAll(`"/${dir}/`, `"${base}${dir}/`)
          .replaceAll(`'/${dir}/`, `'${base}${dir}/`)
          .replaceAll(`\`/${dir}/`, `\`${base}${dir}/`)
      }
      return out
    },
  }
}

export interface DevImagesPluginOptions {
  /**
   * Whether to copy all of the images (~130 MB) into the build output.
   * Default: `false`. Only the Pages site root (niivue examples) needs them;
   * otherwise each app build, in every worktree and in the Nx cache, would
   * hold its own copy. `vite preview` serves them regardless.
   */
  emit?: boolean
}

/**
 * Vite plugin that serves images from @niivue/dev-images during dev and
 * preview, and can emit them as assets during build.
 *
 * Files in the images directory are served at their relative path.
 * For example, `images/volumes/mni152.nii.gz` is served at `/volumes/mni152.nii.gz`.
 */
export function devImagesPlugin(options?: DevImagesPluginOptions): Plugin {
  const shouldEmit = options?.emit ?? false
  return {
    name: 'niivue-dev-images',

    // Preview too: builds do not emit images by default.
    configurePreviewServer: mountImages,
    configureServer: mountImages,

    generateBundle() {
      if (!shouldEmit) return
      for (const relPath of walkDir(imagesDir, imagesDir)) {
        const filePath = resolve(imagesDir, relPath)
        this.emitFile({
          type: 'asset',
          fileName: relPath,
          source: fs.readFileSync(filePath),
        })
      }
    },
  }
}
