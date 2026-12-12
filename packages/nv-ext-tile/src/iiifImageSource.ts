import type {
  NVSlideAttribution,
  NVSlideLevelManifest,
  NVSlideManifest,
  NVSlideTileManifest,
  SlideFetch,
} from '@niivue/niivue'
import { cleanAttribution } from './attribution'
import { originFetch, readOk } from './rangeFetch'
import { gridLevels, UrlTileSource } from './urlTiles'

/** A JSON object of unknown shape: IIIF documents are untrusted. */
export type IiifDoc = { readonly [key: string]: unknown }

/** The objects of a property that holds one, an array of them, or nothing. */
export const iiifDocs = (v: unknown): IiifDoc[] =>
  [v].flat().filter((d): d is IiifDoc => !!d && typeof d === 'object')

export const isHttp = (v: unknown): v is string =>
  typeof v === 'string' && /^https?:\/\//i.test(v)

/** `url`, over https when `doc`, which names it, is on the same host: browsers block the mix. */
export function upgraded(url: string, doc: string): string {
  const { protocol, host } = new URL(doc)
  return protocol === 'https:' &&
    url.toLowerCase().startsWith(`http://${host}/`)
    ? `https${url.slice(4)}`
    : url
}

const ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&nbsp;': ' ',
}

/**
 * The text of a label or credit: a string, a v2 `{ '@value' }` or a v3
 * language map (English, else no language, else the first). Markup is dropped;
 * the result is still plain text, never HTML.
 */
export function iiifText(v: unknown): string[] {
  if (typeof v === 'string')
    return [
      v
        .replace(/<[^<>]*>/g, ' ')
        .replace(/&[a-z#0-9]{2,5};/g, (e) => ENTITIES[e] ?? e)
        .replace(/\s+/g, ' ')
        .trim(),
    ].filter(Boolean)
  if (Array.isArray(v)) return v.flatMap(iiifText)
  const [d] = iiifDocs(v)
  return d ? iiifText(d['@value'] ?? d.en ?? d.none ?? Object.values(d)[0]) : []
}

/** The credit a manifest, collection or info.json states (v2 or v3). */
export function iiifAttribution(doc: IiifDoc): NVSlideAttribution | undefined {
  const [required] = iiifDocs(doc.requiredStatement)
  return cleanAttribution({
    title: iiifText(doc.label).join(', '),
    url: iiifDocs(doc.homepage)[0]?.id as string,
    license: iiifText(doc.rights ?? doc.license)[0],
    // A provider's label goes on to its postal address.
    credit:
      // Some servers repeat one text per language.
      [...new Set(iiifText(required?.value ?? doc.attribution))].join(', ') ||
      iiifText(iiifDocs(doc.provider)[0]?.label)[0],
  })
}

export interface IiifImageOptions {
  /** Reads on the info.json's origin; tiles elsewhere are read without credentials. */
  fetch?: SlideFetch
  signal?: AbortSignal
  /** Default: what the info.json states. */
  attribution?: NVSlideAttribution
}

const MAX_SIDE = 2 ** 31 - 1
const MAX_TILE = 8192
const MAX_LEVELS = 32

// Levels 1 and 2 serve any region at any size, so they need declare no tiles.
const ANY_REGION =
  /^(https?:\/\/iiif\.io\/api\/image\/[23]\/(.*\/)?)?level[12](\.json)?$/
const ANY_TILES: IiifDoc = {
  width: 512,
  scaleFactors: Array.from({ length: 23 }, (_, i) => 2 ** i), // to MAX_SIDE
}

/**
 * A IIIF Image API service (v2 or v3), from its info.json. Its tiles are read
 * as JPEG; one that declares none gets 512 px tiles, or is refused at level 0.
 */
export class IiifImageSource extends UrlTileSource {
  private constructor(
    manifest: NVSlideManifest,
    fetch: SlideFetch,
    private readonly base: string,
    private readonly isV3: boolean,
    // Per level. Not `downsample`, which is rounded to whole level pixels.
    private readonly scales: readonly number[],
  ) {
    super(manifest, fetch)
  }

  static async fromUrl(
    url: string,
    options: IiifImageOptions = {},
  ): Promise<IiifImageSource> {
    const infoUrl = new URL(url, globalThis.location?.href).href
    const body = await readOk(
      await originFetch(options.fetch, infoUrl)(infoUrl, {
        signal: options.signal,
      }),
      'IIIF info.json',
      1 << 20,
    )
    const json = JSON.parse(new TextDecoder().decode(body))
    return IiifImageSource.fromInfo(json, infoUrl, options)
  }

  /** `fromUrl` for an info.json already read from `infoUrl` (absolute) and parsed. */
  static fromInfo(
    json: unknown,
    infoUrl: string,
    { fetch, attribution }: Omit<IiifImageOptions, 'signal'> = {},
  ): IiifImageSource {
    const info = iiifDocs(json)[0] ?? {}
    const invalid = (what: string) =>
      new Error(`${infoUrl}: invalid info.json: ${what}`)
    const int = (v: unknown, name: string, max: number): number => {
      if (!Number.isInteger(v) || (v as number) < 1 || (v as number) > max)
        throw invalid(`${name} must be an integer from 1 to ${max}`)
      return v as number
    }
    const isV3 = info.type === 'ImageService3'
    // Tiles live under the id, which need not be where info.json was read.
    const id = info.id ?? info['@id']
    if (!isHttp(id)) throw invalid('no http(s) id')
    const width = int(info.width, 'width', MAX_SIDE)
    const height = int(info.height, 'height', MAX_SIDE)
    const tiles = iiifDocs(info.tiles)
    const profiles = [info.profile].flat()
    const anyRegion = [
      ...profiles,
      ...iiifDocs(profiles).map((p) => p.id ?? p['@id']),
    ].some((p) => typeof p === 'string' && ANY_REGION.test(p))
    const tile =
      tiles.find((t) => [t.scaleFactors].flat().includes(1)) ??
      tiles[0] ??
      (anyRegion ? ANY_TILES : undefined)
    if (!tile) throw new Error(`${infoUrl}: the server offers no tiles`)
    const factors = tile.scaleFactors
    if (!Array.isArray(factors)) throw invalid('tiles without scaleFactors')
    if (factors.length > MAX_LEVELS)
      throw invalid(`over ${MAX_LEVELS} scaleFactors`)
    const tileWidth = int(tile.width, 'tile width', MAX_TILE)
    const tileHeight = int(tile.height ?? tileWidth, 'tile height', MAX_TILE)
    const scales = [
      ...new Set(factors.map((s) => int(s, 'scaleFactor', MAX_SIDE))),
    ].sort((a, b) => a - b)
    if (scales[0] !== 1) throw invalid('no full-size tiles')
    const base = upgraded(id, infoUrl).replace(/\/+$/, '')
    return new IiifImageSource(
      {
        id: base,
        name: base.slice(base.lastIndexOf('/') + 1),
        format: 'iiif',
        width,
        height,
        dtype: 'uint8',
        channels: 'encoded-rgb',
        displayYAxis: 'down',
        levels: gridLevels(
          width,
          height,
          tileWidth,
          tileHeight,
          scales,
          'image/jpeg',
        ),
        attribution: cleanAttribution(attribution) ?? iiifAttribution(info),
      },
      originFetch(fetch, infoUrl),
      base,
      isV3,
      scales,
    )
  }

  protected tileUrl(
    level: NVSlideLevelManifest,
    tile: NVSlideTileManifest,
  ): string {
    const s = this.scales[level.index] as number
    const { tileWidth, tileHeight } = level as Required<NVSlideLevelManifest>
    const x = tile.x * tileWidth * s
    const y = tile.y * tileHeight * s
    const w = Math.min(tileWidth * s, this.manifest.width - x)
    const h = Math.min(tileHeight * s, this.manifest.height - y)
    // Each version's canonical region and size, all a static (level 0) server has.
    const whole = w === this.manifest.width && h === this.manifest.height
    const region = whole ? 'full' : `${x},${y},${w},${h}`
    const size = `${tile.width},${this.isV3 ? tile.height : ''}`
    return `${this.base}/${region}/${size}/0/default.jpg`
  }
}
