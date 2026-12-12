// What the formats whose tiles are separate images, each at its own URL, share.

import {
  MAX_SLIDE_GRID,
  type NVSlideLevelManifest,
  type NVSlideManifest,
  type NVSlideTileManifest,
  readCapped,
  type SlideFetch,
  type SlideSourceHost,
  type SlideTileSource,
} from '@niivue/niivue'
import { MAX_BODY, refuseReply } from './rangeFetch'

/**
 * Levels, finest first, of a `width x height` image at each of `downsamples`
 * (ascending), down to the first that fits one tile. Refused over 2^22 tiles
 * in all, before the level that passes it is built.
 */
export function gridLevels(
  width: number,
  height: number,
  tileWidth: number,
  tileHeight: number,
  downsamples: readonly number[],
  codec: NVSlideLevelManifest['codec'],
): NVSlideLevelManifest[] {
  const levels: NVSlideLevelManifest[] = []
  let total = 0
  for (const [index, s] of downsamples.entries()) {
    const w = Math.ceil(width / s)
    const h = Math.ceil(height / s)
    const columns = Math.ceil(w / tileWidth)
    const rows = Math.ceil(h / tileHeight)
    total += columns * rows
    if (total > MAX_SLIDE_GRID)
      throw new Error(
        `Slide has ${total} tiles, over the ${MAX_SLIDE_GRID} it may hold`,
      )
    const tiles: NVSlideTileManifest[] = []
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < columns; x++)
        tiles.push({
          x,
          y,
          width: Math.min(tileWidth, w - x * tileWidth),
          height: Math.min(tileHeight, h - y * tileHeight),
        })
    levels.push({
      index,
      width: w,
      height: h,
      downsample: width / w,
      tileWidth,
      tileHeight,
      columns,
      rows,
      codec,
      tiles,
    })
    if (tiles.length === 1) break
  }
  return levels
}

/** A tile's bytes, refused unless the status is OK. */
export async function tileBody(
  response: Response,
  url: string,
): Promise<Uint8Array> {
  if (!response.ok)
    await refuseReply(response, `HTTP ${response.status} for ${url}`)
  return readCapped(response, MAX_BODY)
}

/** Reads each tile whole, by a plain GET of its own URL. */
export abstract class UrlTileSource implements SlideTileSource {
  private host: SlideSourceHost | null = null

  protected constructor(
    readonly manifest: NVSlideManifest,
    protected readonly fetch: SlideFetch,
    // Extra pixels on a tile's shared edges, cropped off: the grid is
    // edge to edge. The level codec is then raw-rgba.
    private readonly overlap = 0,
  ) {}

  protected abstract tileUrl(
    level: NVSlideLevelManifest,
    tile: NVSlideTileManifest,
  ): string

  protected async readTile(
    level: NVSlideLevelManifest,
    tile: NVSlideTileManifest,
    signal?: AbortSignal,
  ): Promise<Uint8Array> {
    const url = this.tileUrl(level, tile)
    return tileBody(await this.fetch(url, { signal }), url)
  }

  bind(host: SlideSourceHost): void {
    this.host = host
  }

  async fetchTileBytes(
    level: NVSlideLevelManifest,
    tile: NVSlideTileManifest,
    label: string,
    signal?: AbortSignal,
  ): Promise<Uint8Array> {
    this.host?.pushRangeEvent({ label, status: 'pending' })
    let bytes: Uint8Array
    try {
      bytes = await this.readTile(level, tile, signal)
    } catch (error) {
      this.host?.updateRangeEvent(label, signal?.aborted ? 'aborted' : 'failed')
      throw error
    }
    this.host?.addWireBytes(bytes.byteLength)
    this.host?.updateRangeEvent(label, 'hit')
    if (!this.overlap) return bytes
    signal?.throwIfAborted()
    const { width, height } = tile
    const image = await createImageBitmap(
      new Blob([bytes.slice()]),
      tile.x > 0 ? this.overlap : 0,
      tile.y > 0 ? this.overlap : 0,
      width,
      height,
    )
    try {
      const ctx = new OffscreenCanvas(width, height).getContext('2d')
      if (!ctx) throw new Error('Unable to create 2D context for image decode')
      ctx.drawImage(image, 0, 0)
      return new Uint8Array(ctx.getImageData(0, 0, width, height).data.buffer)
    } finally {
      image.close()
    }
  }
}
