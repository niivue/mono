import type {
  NVSlideLevelManifest,
  NVSlideManifest,
  NVSlideTileManifest,
} from '@/slide/NVSlide'
import type { SlideSourceHost } from '@/slide/slideSource'

/** No-op host for exercising slide tile sources without an NVSlide instance. */
export const NO_SLIDE_HOST: SlideSourceHost = {
  resolveUrl: (url) => url,
  addWireBytes() {},
  rangeHit() {},
  rangeFallback() {},
  channelInfoChanged() {},
  pushRangeEvent() {},
  updateRangeEvent() {},
}

export type SlideLevelOpts = Partial<NVSlideLevelManifest> & {
  columns: number
  rows: number
  tileWidth: number
  tileHeight?: number
  tileExtra?: (x: number, y: number) => Partial<NVSlideTileManifest>
}

/** Build a grid-tiled level manifest, clipping edge tiles when width/height are given. */
export function makeSlideLevel(opts: SlideLevelOpts): NVSlideLevelManifest {
  const { columns, rows, tileWidth, tileExtra, ...rest } = opts
  const tileHeight = opts.tileHeight ?? tileWidth
  const width = rest.width ?? columns * tileWidth
  const height = rest.height ?? rows * tileHeight
  const tiles: NVSlideTileManifest[] = []
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < columns; x++) {
      tiles.push({
        x,
        y,
        width: Math.min(tileWidth, width - x * tileWidth),
        height: Math.min(tileHeight, height - y * tileHeight),
        ...tileExtra?.(x, y),
      })
    }
  }
  return {
    index: 0,
    downsample: 1,
    columns,
    rows,
    tileWidth,
    tileHeight,
    width,
    height,
    tiles,
    ...rest,
  }
}

/** Build a slide manifest, defaulting width/height/tileSize from levels[0]. */
export function makeSlideManifest(
  opts: Partial<NVSlideManifest> & { levels: NVSlideLevelManifest[] },
): NVSlideManifest {
  const l0 = opts.levels[0]
  return {
    id: 'test-slide',
    name: 'Test slide',
    width: l0?.width ?? 0,
    height: l0?.height ?? 0,
    tileSize: l0?.tileWidth ?? 256,
    dtype: 'uint8',
    channels: 'encoded-rgb',
    ...opts,
  }
}
