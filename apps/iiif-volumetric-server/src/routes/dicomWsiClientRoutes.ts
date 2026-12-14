import fs from 'node:fs/promises'
import path from 'node:path'

import type { NVSlideManifest } from '@niivue/niivue'
import type { Express } from 'express'

import type { Registry, RegistryEntry } from '../registry.ts'
import { asyncHandler, HttpError } from '../util/http.ts'

// JPEG 2000 and JPEG-LS need the viewer's registered decoder. Only baseline and
// extended JPEG decode in the browser; any other syntax (lossless JPEG, HTJ2K) is refused.
export function codecFor(
  uid: string,
): 'image/jpeg' | 'image/jp2' | 'image/jls' {
  if (/^1\.2\.840\.10008\.1\.2\.4\.9[01]$/.test(uid)) return 'image/jp2'
  if (/^1\.2\.840\.10008\.1\.2\.4\.8[01]$/.test(uid)) return 'image/jls'
  if (/^1\.2\.840\.10008\.1\.2\.4\.5[01]$/.test(uid)) return 'image/jpeg'
  throw new HttpError(
    415,
    `Unsupported DICOM-WSI transfer syntax ${uid || '(none)'}`,
  )
}

const manifestCache = new Map<string, Promise<NVSlideManifest>>()

function dicomEntry(registry: Registry, id: string): RegistryEntry {
  const entry = registry.get(id)
  if (!entry) throw new HttpError(404, `Unknown volume id: ${id}`)
  if (entry.format !== 'dicom-wsi') {
    throw new HttpError(400, `${id} is ${entry.format}, not dicom-wsi`)
  }
  return entry
}

function fileUrl(fileName: string): string {
  return `files/${encodeURIComponent(fileName)}`
}

async function buildClientManifest(
  entry: RegistryEntry,
): Promise<NVSlideManifest> {
  const { indexDicomWsi, manifestFromIndex } = await import(
    '@niivue/nv-ext-tile/dicom'
  )
  // Bun files stand in for browser Files: the index reads them with slice().
  const files = (await fs.readdir(entry.source))
    .filter((name) => /\.dcm$/i.test(name))
    .sort()
    .map((name) => {
      const f = Bun.file(path.join(entry.source, name))
      const { size, lastModified } = f
      const slice = (a?: number, b?: number) => f.slice(a, b)
      return { name, webkitRelativePath: '', size, lastModified, slice }
    }) as unknown as File[]
  const index = await indexDicomWsi(files)
  const slide = index.slides[0]
  if (!slide) throw new Error(`No VOLUME levels found for ${entry.id}`)
  for (const level of slide.levels) {
    const inst = slide.instances[level.instances[0] as number]
    if (!inst?.native) codecFor(inst?.transferSyntax ?? '')
  }
  const manifest = await manifestFromIndex(slide, files, (i) => fileUrl(i.file))
  manifest.id = entry.id
  manifest.name = `${entry.id} DICOM-WSI range manifest`
  return manifest
}

function cachedManifest(entry: RegistryEntry): Promise<NVSlideManifest> {
  const cached = manifestCache.get(entry.id)
  if (cached) return cached
  const pending = buildClientManifest(entry)
  manifestCache.set(entry.id, pending)
  return pending
}

export function mountDicomWsiClientRoutes(
  app: Express,
  registry: Registry,
): void {
  app.get(
    '/dicom-wsi/:id/manifest.json',
    asyncHandler(async (req, res) => {
      const entry = dicomEntry(registry, req.params.id)
      const manifest = await cachedManifest(entry)
      res.set('Content-Type', 'application/json')
      res.set('Cache-Control', 'public, max-age=3600')
      res.json(manifest)
    }),
  )

  app.get(
    '/dicom-wsi/:id/files/:fileName',
    asyncHandler(async (req, res) => {
      const entry = dicomEntry(registry, req.params.id)
      const fileName = req.params.fileName
      if (!/^[A-Za-z0-9._-]+\.dcm$/i.test(fileName)) {
        throw new HttpError(400, `Invalid DICOM file name: ${fileName}`)
      }
      const fullPath = path.join(entry.source, fileName)
      const relative = path.relative(entry.source, fullPath)
      if (relative.startsWith('..') || path.isAbsolute(relative)) {
        throw new HttpError(400, `Invalid DICOM file path: ${fileName}`)
      }
      res.set('Content-Type', 'application/dicom')
      res.set('Cache-Control', 'public, max-age=3600')
      res.sendFile(path.resolve(fullPath), { acceptRanges: true })
    }),
  )
}
