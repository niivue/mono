// IIIF Presentation manifests and collections (v2 and v3). Versions mix: a v3
// manifest may embed v2 image services.
import type { NVSlideAttribution } from '@niivue/niivue'
import {
  type IiifDoc,
  iiifAttribution,
  iiifDocs,
  iiifText,
  isHttp,
} from './iiifImageSource'

interface Entry {
  label: string
  url: string
}

export interface IiifListing {
  id: unknown
  attribution?: NVSlideAttribution
  /** A manifest's canvases, each the info.json of its image. */
  images: Entry[]
  /** A collection's manifests and collections. */
  members: Entry[]
  skipped: { label: string; reason: string }[]
}

const idOf = (d: IiifDoc) => d.id ?? d['@id']
const typeOf = (d: IiifDoc) => String(d.type ?? d['@type']).replace(/^sc:/, '')

const isImageService = (s: IiifDoc) =>
  /^ImageService[23]$/.test(typeOf(s)) ||
  /iiif\.io\/api\/image\/[23]\//.test(JSON.stringify(s.profile ?? ''))

const needsLogin = (s: IiifDoc) =>
  /\/api\/auth\/|"Auth\w+Service/.test(JSON.stringify(s.service ?? ''))

/** A canvas's images, v3 or v2, less those painted over part of it. */
const imagesOf = (canvas: IiifDoc): IiifDoc[] =>
  [
    ...iiifDocs(canvas.items).flatMap((page) => iiifDocs(page.items)),
    ...iiifDocs(canvas.images),
  ]
    .filter(
      (a) => !/xywh=(?!0,0,)/.test(JSON.stringify(a.target ?? a.on ?? '')),
    )
    .flatMap((a) => iiifDocs(a.body ?? a.resource))

export function parseIiifManifest(json: unknown): IiifListing {
  const doc = iiifDocs(json)[0] ?? {}
  const listing: IiifListing = {
    id: idOf(doc),
    attribution: iiifAttribution(doc),
    images: [],
    members: [],
    skipped: [],
  }
  const type = typeOf(doc)
  if (type === 'Collection') {
    const members = [doc.items, doc.collections, doc.manifests, doc.members]
    for (const m of members.flatMap(iiifDocs)) {
      const url = idOf(m)
      const label = iiifText(m.label).join(', ') || String(url)
      if (/^(Manifest|Collection)$/.test(typeOf(m)) && isHttp(url))
        listing.members.push({ label, url })
      else listing.skipped.push({ label, reason: 'not a manifest' })
    }
    return listing
  }
  if (type !== 'Manifest')
    throw new Error('Not a IIIF Presentation 2 or 3 manifest or collection')
  const canvases = doc.items ?? iiifDocs(doc.sequences)[0]?.canvases
  for (const [i, canvas] of iiifDocs(canvases).entries()) {
    // Numbered: a book's canvases are often all labelled "-".
    const text = iiifText(canvas.label).join(', ')
    const label = `canvas ${i + 1}${/[\p{L}\p{N}]/u.test(text) ? `: ${text}` : ''}`
    const service = imagesOf(canvas)
      .flatMap((image) => iiifDocs(image.service))
      .find(isImageService)
    const id = service && idOf(service)
    if (!isHttp(id))
      listing.skipped.push({ label, reason: 'no IIIF image service' })
    else if (needsLogin(service as IiifDoc))
      listing.skipped.push({ label, reason: 'needs a login' })
    else
      listing.images.push({
        label,
        url: `${id.replace(/\/+$/, '')}/info.json`,
      })
  }
  return listing
}
