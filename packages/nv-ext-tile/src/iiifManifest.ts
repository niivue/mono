// IIIF Presentation manifests and collections (v2 and v3). Versions mix: a v3
// manifest may embed v2 image services.
import type { NVSlideAttribution } from '@niivue/niivue'
import {
  type IiifDoc,
  iiifAttribution,
  iiifDocs,
  iiifText,
  isHttp,
  upgraded,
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
  /iiif\.io\/api\/image\/[23]\//.test(
    JSON.stringify([s.profile, s['@context']]),
  )

/** Which IIIF document `json` is, if any; only its own properties count. */
export function iiifKind(json: unknown): 'iiif' | 'iiif-manifest' | null {
  const doc = iiifDocs(json)[0] ?? {}
  if (
    /^(Manifest|Collection)$/.test(typeOf(doc)) ||
    /iiif\.io\/api\/presentation\/[23]\//.test(
      JSON.stringify(doc['@context'] ?? ''),
    )
  )
    return 'iiif-manifest'
  return doc.protocol === 'http://iiif.io/api/image' || isImageService(doc)
    ? 'iiif'
    : null
}

const needsLogin = (s: IiifDoc) =>
  /\/api\/auth\/|"Auth\w+Service/.test(JSON.stringify(s.service ?? ''))

/** The service of the image that fills a canvas (v3 or v2), else why it has none. */
function serviceOf(canvas: IiifDoc): IiifDoc | string {
  const painted = [
    ...iiifDocs(canvas.items).flatMap((page) => iiifDocs(page.items)),
    ...iiifDocs(canvas.images),
  ]
  const whole = painted.filter((a) => {
    const target = JSON.stringify(a.target ?? a.on ?? '')
    if (!target.includes('xywh=')) return true
    const [, w, h] = /xywh=0,0,([\d.]+),([\d.]+)/.exec(target) ?? []
    // Sizes may be rounded.
    return (
      Number(w) >= 0.98 * Number(canvas.width) &&
      Number(h) >= 0.98 * Number(canvas.height)
    )
  })
  const images = whole.flatMap((a) => iiifDocs(a.body ?? a.resource))
  const service = images
    .flatMap((image) => iiifDocs(image.service))
    .find(isImageService)
  if (service) return needsLogin(service) ? 'needs a login' : service
  if (painted.length && !whole.length) return 'its images fill only part of it'
  return images.some((image) => /Choice$/.test(typeOf(image)))
    ? 'a choice of images'
    : 'no IIIF image service'
}

/** Lists `json`, read from `docUrl`. */
export function parseIiifManifest(json: unknown, docUrl: string): IiifListing {
  const doc = iiifDocs(json)[0] ?? {}
  const urlOf = (d: IiifDoc) => {
    const id = idOf(d)
    return isHttp(id) ? upgraded(id, docUrl) : undefined
  }
  const listing: IiifListing = {
    id: urlOf(doc),
    attribution: iiifAttribution(doc),
    images: [],
    members: [],
    skipped: [],
  }
  const type = typeOf(doc)
  if (type === 'Collection') {
    const members = [doc.items, doc.collections, doc.manifests, doc.members]
    for (const m of members.flatMap(iiifDocs)) {
      const url = urlOf(m)
      const label = iiifText(m.label).join(', ') || String(idOf(m))
      if (/^(Manifest|Collection)$/.test(typeOf(m)) && url)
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
    const service = serviceOf(canvas)
    const id = typeof service === 'string' ? undefined : urlOf(service)
    if (id)
      listing.images.push({
        label,
        url: `${id.replace(/\/+$/, '')}/info.json`,
      })
    else
      listing.skipped.push({
        label,
        reason: typeof service === 'string' ? service : 'no IIIF image service',
      })
  }
  return listing
}
