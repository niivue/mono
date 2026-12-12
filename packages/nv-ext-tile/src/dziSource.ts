import type {
  NVSlideLevelManifest,
  NVSlideManifest,
  NVSlideTileManifest,
  SlideFetch,
} from '@niivue/niivue'
import { readOk, slideFetch } from './rangeFetch'
import { gridLevels, MAX_SIDE, MAX_TILE, UrlTileSource } from './urlTiles'

// DeepZoom (DZI) descriptor: <Image TileSize Overlap Format><Size Width Height/>.
export interface DziDescriptor {
  tileSize: number
  overlap: number
  format: string
  width: number
  height: number
}

// Parse a .dzi descriptor. Regex-based (the schema is a flat two-element XML), so
// it works in both the browser and Node without a DOMParser.
export function parseDziDescriptor(xml: string): DziDescriptor {
  const attr = (name: string): string | null => {
    const m = new RegExp(`${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(xml)
    return m ? (m[1] ?? m[2] ?? null) : null
  }
  const int = (
    name: string,
    min: number,
    max: number,
    fallback?: string,
  ): number => {
    const value = Number(attr(name) ?? fallback)
    if (!Number.isInteger(value) || value < min || value > max) {
      throw new Error(
        `Invalid .dzi descriptor: ${name} must be an integer from ${min} to ${max}`,
      )
    }
    return value
  }
  const format = (attr('Format') ?? 'jpeg').toLowerCase()
  if (!DZI_FORMATS.includes(format)) {
    throw new Error(`Unsupported .dzi tile format "${format}"`)
  }
  return {
    tileSize: int('TileSize', 1, MAX_TILE),
    overlap: int('Overlap', 0, MAX_TILE, '0'),
    format,
    width: int('Width', 1, MAX_SIDE),
    height: int('Height', 1, MAX_SIDE),
  }
}

// Tile formats the browser decodes natively (createImageBitmap sniffs the bytes).
const DZI_FORMATS = ['jpeg', 'jpg', 'png', 'webp']

// Build the NVSlide pyramid manifest from a DZI descriptor. DZI levels run
// 0 (1x1) .. maxLevel (full res); we emit finest-first (index 0 = maxLevel) down
// to the first single-tile level, and remember each index's DZI level so the
// source can address tiles at `{base}_files/{dziLevel}/{col}_{row}.{ext}`.
export function buildDziManifest(
  desc: DziDescriptor,
  id: string,
): { manifest: NVSlideManifest; dziLevelForIndex: number[] } {
  const { tileSize, overlap, width, height } = desc
  const maxLevel = Math.ceil(Math.log2(Math.max(width, height)))
  const levels = gridLevels(
    width,
    height,
    tileSize,
    tileSize,
    Array.from({ length: maxLevel + 1 }, (_, i) => 2 ** i),
    // overlap > 0: DziSource decodes + crops each tile to its core, returning
    // raw RGBA; overlap 0: the JPEG bytes pass straight to the image/jpeg decoder.
    overlap > 0 ? 'raw-rgba' : 'image/jpeg',
  )
  const manifest: NVSlideManifest = {
    id,
    name: `${id} (DZI)`,
    format: 'dzi',
    width,
    height,
    tileSize,
    dtype: 'uint8',
    channels: 'encoded-rgb',
    displayYAxis: 'down',
    levels,
  }
  return { manifest, dziLevelForIndex: levels.map((_, i) => maxLevel - i) }
}

/**
 * DeepZoom (DZI) slide source. Each tile is a separate image fetched by URL
 * (`{base}_files/{dziLevel}/{col}_{row}.{ext}`) with a plain GET — unlike the
 * byte-range manifest source. For overlap > 0 (the common case, e.g.
 * OpenSeadragon pyramids) the decoded tile is cropped to its grid-aligned core
 * and returned as raw RGBA, so the tile placement model (grid-aligned) stays
 * correct; for overlap 0 the JPEG bytes pass straight through.
 */
export class DziSource extends UrlTileSource {
  // The other JPEG spelling, tried on each 404 until one succeeds, then null.
  private altSuffix: string | null

  private constructor(
    manifest: NVSlideManifest,
    fetch: SlideFetch,
    overlap: number,
    private readonly tilesBase: string,
    private tileSuffix: string, // ".jpg" plus the descriptor's query
    private readonly dziLevelForIndex: number[],
  ) {
    super(manifest, fetch, overlap)
    const jpeg = /^\.jpe?g/.exec(tileSuffix)?.[0]
    this.altSuffix = jpeg
      ? (jpeg === '.jpg' ? '.jpeg' : '.jpg') + tileSuffix.slice(jpeg.length)
      : null
  }

  static async fromUrl(
    dziUrl: string,
    id?: string,
    signal?: AbortSignal,
    fetch?: SlideFetch,
  ): Promise<DziSource> {
    const read = slideFetch(fetch)
    const xml = await readOk(await read(dziUrl, { signal }), 'DZI descriptor')
    const desc = parseDziDescriptor(new TextDecoder().decode(xml))
    // Tiles keep the descriptor's query (cache version, auth token); not its fragment.
    const url = dziUrl.replace(/#.*/, '')
    const q = url.indexOf('?')
    const path = q < 0 ? url : url.slice(0, q)
    const query = q < 0 ? '' : url.slice(q)
    const name = id ?? path.replace(/^.*\//, '').replace(/\.dzi$/i, '')
    const { manifest, dziLevelForIndex } = buildDziManifest(desc, name)
    const ext = desc.format === 'jpeg' ? 'jpg' : desc.format
    return new DziSource(
      manifest,
      read,
      desc.overlap,
      // "<base>.dzi" -> tiles live under "<base>_files/".
      path.replace(/\.dzi$/i, '_files'),
      `.${ext}${query}`,
      dziLevelForIndex,
    )
  }

  protected tileUrl(
    level: NVSlideLevelManifest,
    tile: NVSlideTileManifest,
    suffix = this.tileSuffix,
  ): string {
    return `${this.tilesBase}/${this.dziLevelForIndex[level.index]}/${tile.x}_${tile.y}${suffix}`
  }

  protected override async readTile(
    level: NVSlideLevelManifest,
    tile: NVSlideTileManifest,
    signal?: AbortSignal,
  ): Promise<Uint8Array> {
    let suffix = this.tileSuffix
    let url = this.tileUrl(level, tile, suffix)
    let response = await this.fetch(url, { signal })
    // Format "jpeg" means .jpeg tiles to OpenSeadragon and libvips but .jpg
    // to other writers: on a 404 try the other spelling, or the one another
    // tile settled while this one was in flight.
    const alt = this.tileSuffix !== suffix ? this.tileSuffix : this.altSuffix
    if (response.status === 404 && alt) {
      await response.body?.cancel()
      const altUrl = this.tileUrl(level, tile, alt)
      const altResponse = await this.fetch(altUrl, { signal })
      if (altResponse.status === 404) await altResponse.body?.cancel()
      else [suffix, url, response] = [alt, altUrl, altResponse]
    }
    const bytes = await readOk(response, `${url}:`)
    // Only a success settles the spelling.
    this.tileSuffix = suffix
    this.altSuffix = null
    return bytes
  }
}
