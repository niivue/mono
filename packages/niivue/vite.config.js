import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs'
import { extname, resolve } from 'node:path'
import { pipeline } from 'node:stream'
import { fileURLToPath, URL } from 'node:url'
import { devImagesPlugin } from '@niivue/dev-images/vite-plugin'
import { defineConfig } from 'vite'

const root = fileURLToPath(new URL('.', import.meta.url))
const repoRoot = resolve(root, '../..')
const src = (path) => resolve(root, 'src', path)

// The demo apps .github/build-pages.sh publishes beside the examples.
const SITE_APPS = readFileSync(
  resolve(repoRoot, '.github/pages/apps.txt'),
  'utf8',
)
  .split(/\s+/)
  .filter(Boolean)
const appDir = (name) => resolve(repoRoot, 'apps', name)
// Vite's /@fs URLs need forward slashes and a leading slash. On Windows
// resolve() returns "H:\..." (backslashes, no leading slash), which 404s.
const posixPath = (path) => path.replace(/\\/g, '/')
const fsUrl = (path) => `/@fs/${posixPath(path).replace(/^\/+/, '')}`

// Lay the dev server out like the GitHub Pages site, so the landing page and
// the gallery's links to the demo apps work locally: `/` serves the landing
// page and `/<app>/...` serves apps/<app> (its html with module scripts mapped
// to the app's own files, its public/ files, and its sources). Each app also
// keeps its own dev server: `bunx nx dev <app>`.
function pagesSiteDevPlugin() {
  return {
    name: 'pages-site-dev',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const [path, query = ''] = (req.url ?? '').split('?')
        if (path === '/' || path === '/index.html') {
          const html = readFileSync(
            resolve(repoRoot, '.github/pages/index.html'),
            'utf8',
          )
          res.setHeader('Content-Type', 'text/html')
          res.end(await server.transformIndexHtml('/index.html', html))
          return
        }
        // The docs site is an Astro app, which this server cannot run: say so
        // rather than 404.
        if (path === '/docs' || path.startsWith('/docs/')) {
          res.setHeader('Content-Type', 'text/html')
          res.end(
            '<!doctype html><meta charset="utf-8"><title>Docs</title>' +
              '<body style="font:16px system-ui;padding:2em;max-width:40em">' +
              '<h1>Docs are not served by this dev server</h1>' +
              '<p>The published site builds them from <code>apps/docs</code>. ' +
              'Run <code>bunx nx dev docs-site</code> for a live copy, or ' +
              '<code>.github/build-pages.sh --serve</code> for the whole ' +
              'published site, or read them at ' +
              '<a href="https://niivue.github.io/mono/docs/">niivue.github.io/mono/docs</a>.</p>',
          )
          return
        }
        const [, app, ...rest] = path.split('/')
        // An app fetches its public files from BASE_URL: its own folder when
        // published, '/' here (e.g. demo-ext-save-html's niivue-standalone.js,
        // demo-ext-tile's range-poc/ fixture). This package's own files win.
        if (
          app &&
          !SITE_APPS.includes(app) &&
          !existsSync(resolve(root, app)) &&
          !existsSync(resolve(root, 'public', app))
        ) {
          for (const name of SITE_APPS) {
            const dir = resolve(appDir(name), 'public')
            const file = resolve(dir, path.slice(1))
            if (
              posixPath(file).startsWith(`${posixPath(dir)}/`) &&
              statSync(file, { throwIfNoEntry: false })?.isFile()
            ) {
              req.url = fsUrl(file)
              return next()
            }
          }
        }
        if (!SITE_APPS.includes(app)) return next()
        const dir = appDir(app)
        const file = rest.join('/') || 'index.html'
        if (file.endsWith('.html')) {
          const source = resolve(dir, file)
          // Stay inside the app's folder ("/<app>/../x.html").
          if (
            !posixPath(source).startsWith(`${posixPath(dir)}/`) ||
            !existsSync(source)
          )
            return next()
          // Module scripts, absolute ("/src/x") or relative ("src/x"), load
          // from the app's own folder.
          const html = readFileSync(source, 'utf8')
            .replace(
              /(<script[^>]*\ssrc=")\/?(?!\/|https?:)([^"]+)"/g,
              `$1${fsUrl(dir)}/$2"`,
            )
            // Relative imports in inline module scripts (demo-uikit's pages)
            // too: Vite would resolve them against this package.
            .replace(
              /(\bfrom\s+|\bimport\s*\(\s*)(['"])\.\//g,
              `$1$2${fsUrl(dir)}/`,
            )
          res.setHeader('Content-Type', 'text/html')
          res.end(await server.transformIndexHtml(path, html))
          return
        }
        const fromPublic = resolve(dir, 'public', file)
        const target = existsSync(fromPublic) ? fromPublic : resolve(dir, file)
        // A missing file is a 404, not the SPA fallback: zarr readers probe
        // for metadata files a store may not have. So is a folder, or a path
        // that climbs out of the app ("/<app>/../x").
        const stat = statSync(target, { throwIfNoEntry: false })
        if (
          !stat?.isFile() ||
          !posixPath(target).startsWith(`${posixPath(dir)}/`)
        ) {
          res.statusCode = 404
          res.end()
          return
        }
        // Vite would transform an extensionless file (zarr metadata, chunks)
        // as a JS module; send its bytes.
        if (!extname(target)) {
          res.setHeader('Content-Type', 'application/octet-stream')
          res.setHeader('Accept-Ranges', 'bytes')
          // A sharded zarr reads one inner chunk (and the index, by suffix) as
          // a byte range; the whole shard back as a 200 decodes as garbage.
          // Readers size a shard from Content-Length (HEAD) before ranging it.
          const size = stat.size // one stat: a re-stat throws if the file vanished
          const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '')
          // last < first is an invalid spec: ignore it, send the whole file.
          const invalid = range?.[1] && range[2] && +range[2] < +range[1]
          if (range && (range[1] || range[2]) && !invalid) {
            const start = range[1]
              ? Number(range[1])
              : Math.max(0, size - Number(range[2]))
            const end =
              range[1] && range[2]
                ? Math.min(Number(range[2]), size - 1)
                : size - 1
            if (start > end) {
              res.statusCode = 416
              res.setHeader('Content-Range', `bytes */${size}`)
              res.end()
              return
            }
            res.statusCode = 206
            res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`)
            res.setHeader('Content-Length', end - start + 1)
            // pipeline closes the file when a cancelled brick fetch drops the
            // socket, and routes a vanished file to the callback.
            if (req.method === 'HEAD') res.end()
            else
              pipeline(createReadStream(target, { start, end }), res, () => {})
            return
          }
          res.setHeader('Content-Length', size)
          if (req.method === 'HEAD') res.end()
          else pipeline(createReadStream(target), res, () => {})
          return
        }
        req.url = `${fsUrl(target)}${query ? `?${query}` : ''}`
        next()
      })
    },
  }
}

export default defineConfig({
  plugins: [devImagesPlugin(), pagesSiteDevPlugin()],
  resolve: {
    // The demo apps and the packages they use import @niivue/niivue by name;
    // send them to the source, as the examples are, so dev never runs a stale
    // dist build.
    alias: [
      { find: '@', replacement: src('') },
      { find: /^@niivue\/niivue$/, replacement: src('index.ts') },
      {
        find: /^@niivue\/niivue\/webgpu$/,
        replacement: src('index.webgpu.ts'),
      },
      {
        find: /^@niivue\/niivue\/webgl2$/,
        replacement: src('index.webgl2.ts'),
      },
      {
        find: /^@niivue\/niivue\/viewport$/,
        replacement: src('control/NVCanvasViewportController.ts'),
      },
      {
        find: /^@niivue\/niivue\/scene$/,
        replacement: src('scene/NvSceneController.ts'),
      },
      {
        find: /^@niivue\/niivue\/assets\/(fonts|matcaps)$/,
        replacement: src('assets/$1/index.ts'),
      },
      { find: /^@niivue\/niivue\/uikit$/, replacement: src('uikit/entry.ts') },
      // uikit too, so a uikit edit shows without a rebuild.
      {
        find: /^@niivue\/uikit$/,
        replacement: resolve(repoRoot, 'packages/uikit/src/index.ts'),
      },
      {
        find: /^@niivue\/uikit\/controls$/,
        replacement: resolve(repoRoot, 'packages/uikit/src/controlsEntry.ts'),
      },
    ],
  },
  // dcm2niix's WASM worker breaks when prebundled (the demo-ext-tile pages
  // served here read DICOM through it).
  optimizeDeps: {
    exclude: ['@niivue/dcm2niix'],
  },
  // The e2e server (port 5273) gets its own dependency cache: sharing one
  // breaks a running 8080 server with 504 "Outdated Optimize Dep".
  cacheDir: process.argv.includes('5273')
    ? 'node_modules/.vite-5273'
    : 'node_modules/.vite',
  server: {
    port: 8080,
  },
})
