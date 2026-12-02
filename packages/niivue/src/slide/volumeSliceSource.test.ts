import { describe, expect, test } from 'bun:test'
import type {
  ChunkedVolumeFetch,
  ChunkedVolumeSource,
} from '@/volume/ChunkedVolumeSource'
import type {
  NVSlideLevelManifest,
  NVSlideRangeEvent,
  NVSlideRangeStatus,
  NVSlideTileManifest,
} from './NVSlide'
import type { SlideSourceHost } from './slideSource'
import { VolumeSliceSource } from './volumeSliceSource'

const DT_UINT8 = 2
const DT_UINT16 = 512

/** A pyramid whose voxel value encodes its own (x, y, z) at that level. */
function fakeVolume(
  shapes: Array<[number, number, number]>,
  options: {
    datatypeCode?: number
    value?: (x: number, y: number, z: number, level: number) => number
    calls?: ChunkedVolumeFetch[]
    fail?: boolean
  } = {},
): ChunkedVolumeSource {
  const datatypeCode = options.datatypeCode ?? DT_UINT8
  const value = options.value ?? ((x, y, z) => x + y * 10 + z * 100)
  return {
    levels: shapes.map((shape, level) => ({
      level,
      shape: [...shape],
      spacing: [1, 1, 1],
    })),
    datatypeCode,
    async fetchChunk(req: ChunkedVolumeFetch): Promise<Uint8Array> {
      options.calls?.push({
        ...req,
        texOrigin: [...req.texOrigin],
        texDims: [...req.texDims],
      })
      if (options.fail) throw new Error('boom')
      const [nx, ny, nz] = req.texDims
      const count = nx * ny * nz
      const bytes = new Uint8Array(count * req.bytesPerVoxel)
      const view =
        datatypeCode === DT_UINT16
          ? new Uint16Array(bytes.buffer)
          : datatypeCode === 8 // DT_INT32
            ? new Int32Array(bytes.buffer)
            : new Uint8Array(bytes.buffer)
      let i = 0
      for (let z = 0; z < nz; z++) {
        for (let y = 0; y < ny; y++) {
          for (let x = 0; x < nx; x++) {
            view[i++] = value(
              req.texOrigin[0] + x,
              req.texOrigin[1] + y,
              req.texOrigin[2] + z,
              req.levelIndex,
            )
          }
        }
      }
      return bytes
    },
  }
}

function recordingHost(events: NVSlideRangeEvent[]): SlideSourceHost & {
  wireBytes: number
} {
  const host = {
    wireBytes: 0,
    resolveUrl: (url: string) => url,
    addWireBytes(bytes: number) {
      host.wireBytes += bytes
    },
    rangeHit() {},
    rangeFallback() {},
    channelInfoChanged() {},
    pushRangeEvent(event: NVSlideRangeEvent) {
      events.push({ ...event })
    },
    updateRangeEvent(label: string, status: NVSlideRangeStatus) {
      events.push({ label, status })
    },
  }
  return host
}

// A volume slice has no holes, so its tiles are all present.
function levelOf(
  source: VolumeSliceSource,
  index: number,
): Omit<NVSlideLevelManifest, 'tiles'> & { tiles: NVSlideTileManifest[] } {
  const level = source.manifest.levels[index]
  if (!level) throw new Error(`no level ${index}`)
  if (level.tiles.includes(null)) throw new Error(`level ${index} has a hole`)
  return level as Omit<NVSlideLevelManifest, 'tiles'> & {
    tiles: NVSlideTileManifest[]
  }
}

const samplesOf = (
  source: VolumeSliceSource,
  index: number,
  tile: NVSlideTileManifest,
) =>
  source.fetchTileSamples(
    source.manifest.levels[index] as NVSlideLevelManifest,
    tile,
    [0],
  )

describe('VolumeSliceSource manifest', () => {
  test('mirrors the pyramid, finest first, and stops at one tile', () => {
    const source = new VolumeSliceSource(
      fakeVolume([
        [16, 16, 16],
        [8, 8, 8],
        [4, 4, 4],
        [2, 2, 2],
      ]),
      { tileSize: 8 },
    )
    const { manifest } = source
    expect(manifest.width).toBe(16)
    expect(manifest.height).toBe(16)
    expect(manifest.channels).toBe('gray')
    expect(manifest.channelInfo).toEqual([
      {
        name: 'volume-slice',
        colormap: 'gray',
        window: { calMin: 0, calMax: 255 },
        active: true,
      },
    ])
    expect(manifest.displayYAxis).toBe('up')
    // 16 -> 2x2 tiles, 8 -> one tile and the walk stops there.
    expect(manifest.levels.length).toBe(2)
    expect(manifest.levels.map((l) => l.width)).toEqual([16, 8])
    expect(manifest.levels.map((l) => l.downsample)).toEqual([1, 2])
    expect(manifest.levels.map((l) => l.columns)).toEqual([2, 1])
    expect(manifest.levels[0].tiles.length).toBe(4)
    expect(manifest.levels.map((l) => l.bitsStored)).toEqual([8, 8])
    // Signed and float tiles say so: the controller's default window reads it.
    const typeOf = (datatypeCode: number) =>
      new VolumeSliceSource(fakeVolume([[4, 4, 4]], { datatypeCode })).manifest
        .levels[0]?.sampleType
    expect([typeOf(4), typeOf(16), typeOf(DT_UINT16)]).toEqual([
      'i16',
      'f32',
      undefined,
    ])
  })

  test('clips the tiles that run past a ragged level', () => {
    const source = new VolumeSliceSource(fakeVolume([[10, 6, 4]]), {
      tileSize: 8,
    })
    const tiles = levelOf(source, 0).tiles
    expect(tiles.map((t) => [t.x, t.y, t.width, t.height])).toEqual([
      [0, 0, 8, 6],
      [1, 0, 2, 6],
    ])
  })

  test('transposes the in-plane axes for a coronal or sagittal plane', () => {
    const shape: Array<[number, number, number]> = [[10, 20, 30]]
    const axial = new VolumeSliceSource(fakeVolume(shape), { axis: 'z' })
    const coronal = new VolumeSliceSource(fakeVolume(shape), { axis: 'y' })
    const sagittal = new VolumeSliceSource(fakeVolume(shape), { axis: 'x' })
    expect([axial.manifest.width, axial.manifest.height]).toEqual([10, 20])
    expect([coronal.manifest.width, coronal.manifest.height]).toEqual([10, 30])
    expect([sagittal.manifest.width, sagittal.manifest.height]).toEqual([
      20, 30,
    ])
    expect(axial.planeCount).toBe(30)
    expect(coronal.planeCount).toBe(20)
    expect(sagittal.planeCount).toBe(10)
  })

  test('defaults the plane to the middle and rejects one out of range', () => {
    const source = new VolumeSliceSource(fakeVolume([[8, 8, 9]]))
    expect(source.index).toBe(4)
    expect(
      () => new VolumeSliceSource(fakeVolume([[8, 8, 9]]), { index: 9 }),
    ).toThrow(/out of range/)
    expect(
      () => new VolumeSliceSource(fakeVolume([[8, 8, 9]]), { index: -1 }),
    ).toThrow(/out of range/)
  })

  test('seeds channel 0 from window and colormap; a flat window is one unit', () => {
    const source = new VolumeSliceSource(fakeVolume([[4, 4, 4]]), {
      window: [7, 7],
      colormap: 'hot',
    })
    expect(source.manifest.channelInfo?.[0]).toMatchObject({
      colormap: 'hot',
      window: { calMin: 7, calMax: 8 },
    })
  })

  test('rejects a volume with no levels and a bad tile size', () => {
    expect(() => new VolumeSliceSource(fakeVolume([]))).toThrow(/no levels/)
    expect(
      () => new VolumeSliceSource(fakeVolume([[4, 4, 4]]), { tileSize: 0 }),
    ).toThrow(/positive integer/)
  })

  test('withIndex keeps the appearance and shares the volume source', () => {
    const volume = fakeVolume([[8, 8, 8]])
    const source = new VolumeSliceSource(volume, {
      axis: 'y',
      index: 1,
      window: [0, 40],
      tileSize: 4,
    })
    const moved = source.withIndex(6)
    expect(moved.index).toBe(6)
    expect(moved.axis).toBe('y')
    expect(moved.volume).toBe(volume)
    expect(moved.manifest.levels[0].tileWidth).toBe(4)
  })
})

describe('VolumeSliceSource tiles', () => {
  test('reads the requested plane as samples of the volume type', async () => {
    const calls: ChunkedVolumeFetch[] = []
    const source = new VolumeSliceSource(
      fakeVolume(
        [
          [4, 4, 4],
          [2, 2, 2],
        ],
        { calls, value: (x, y) => x + y * 4 },
      ),
      { tileSize: 4, index: 2, window: [0, 15] },
    )
    const tile = levelOf(source, 0).tiles[0]
    const out = await samplesOf(source, 0, tile)

    expect(calls[0].texOrigin).toEqual([0, 0, 2])
    expect(calls[0].texDims).toEqual([4, 4, 1])
    expect(calls[0].bytesPerVoxel).toBe(1)
    expect(out).toMatchObject({ width: 4, height: 4, bitsStored: 8, planes: 1 })
    expect(out.samples).toBeInstanceOf(Uint8Array)
    expect([...out.samples]).toEqual(Array.from({ length: 16 }, (_, i) => i))
  })

  test('maps in-plane axes the same way for a sagittal plane', async () => {
    const calls: ChunkedVolumeFetch[] = []
    const source = new VolumeSliceSource(fakeVolume([[4, 6, 8]], { calls }), {
      axis: 'x',
      index: 3,
      tileSize: 4,
    })
    const level = levelOf(source, 0)
    // The second tile column steps the FIRST in-plane axis, which is y here.
    const tile = level.tiles.find((t) => t.x === 1 && t.y === 1)
    if (!tile) throw new Error('expected a tile at (1, 1)')
    await samplesOf(source, 0, tile)
    expect(calls[0].texOrigin).toEqual([3, 4, 4])
    expect(calls[0].texDims).toEqual([1, 2, 4])
  })

  test('holds the plane position as the levels coarsen', async () => {
    const calls: ChunkedVolumeFetch[] = []
    const source = new VolumeSliceSource(
      fakeVolume(
        [
          [16, 16, 16],
          [8, 8, 8],
        ],
        { calls },
      ),
      { tileSize: 8, index: 15 },
    )
    await samplesOf(source, 1, levelOf(source, 1).tiles[0])
    expect(calls[0].levelIndex).toBe(1)
    // The last plane of 16 stays the last plane of 8, not plane 15.
    expect(calls[0].texOrigin[2]).toBe(7)
  })

  test('reads 16-bit voxels at the right stride, as uint16', async () => {
    const source = new VolumeSliceSource(
      fakeVolume([[2, 1, 1]], {
        datatypeCode: DT_UINT16,
        value: (x) => (x === 0 ? 300 : 60000),
      }),
      { tileSize: 2, window: [300, 600] },
    )
    const out = await samplesOf(source, 0, levelOf(source, 0).tiles[0])
    expect(out.samples).toBeInstanceOf(Uint16Array)
    expect([...out.samples]).toEqual([300, 60000])
    expect(out.bitsStored).toBe(16)
    expect(source.manifest.levels[0]?.bitsStored).toBe(16)
  })

  test('serves types a tile cannot hold as float32, budgeted at 32 bits', async () => {
    const DT_INT32 = 8
    const source = new VolumeSliceSource(
      fakeVolume([[2, 1, 1]], {
        datatypeCode: DT_INT32,
        value: (x) => (x === 0 ? -70000 : 70000),
      }),
      { tileSize: 2 },
    )
    expect(source.manifest.levels[0]?.bitsStored).toBe(32)
    const out = await samplesOf(source, 0, levelOf(source, 0).tiles[0])
    expect(out.samples).toBeInstanceOf(Float32Array)
    expect([...out.samples]).toEqual([-70000, 70000])
  })

  test('reports a tile to the host as pending then hit', async () => {
    const events: NVSlideRangeEvent[] = []
    const host = recordingHost(events)
    const source = new VolumeSliceSource(fakeVolume([[4, 4, 4]]), {
      tileSize: 4,
    })
    source.bind(host)
    await samplesOf(source, 0, levelOf(source, 0).tiles[0])
    expect(events).toEqual([
      { label: 'L0/0/0', status: 'pending' },
      { label: 'L0/0/0', status: 'hit' },
    ])
    expect(host.wireBytes).toBe(16)
  })

  test('reports a failed read and rethrows', async () => {
    const events: NVSlideRangeEvent[] = []
    const host = recordingHost(events)
    const source = new VolumeSliceSource(
      fakeVolume([[4, 4, 4]], { fail: true }),
      { tileSize: 4 },
    )
    source.bind(host)
    await expect(
      samplesOf(source, 0, levelOf(source, 0).tiles[0]),
    ).rejects.toThrow('boom')
    expect(events.map((e) => e.status)).toEqual(['pending', 'failed'])
  })
})

describe('VolumeSliceSource.intensityRange', () => {
  test('reads the raw range inside a base-pixel box, any corner order', async () => {
    // value = x + 10 y + 100 z; plane z = 2 of an 8 x 8 x 4 volume.
    const source = new VolumeSliceSource(fakeVolume([[8, 8, 4]]), {
      axis: 'z',
      index: 2,
    })
    expect(await source.intensityRange({ x0: 5, y0: 3, x1: 1, y1: 1 })).toEqual(
      [1 + 10 + 200, 5 + 30 + 200],
    )
  })

  test('reads a coarser level in its own pixels; null for a flat box', async () => {
    const calls: ChunkedVolumeFetch[] = []
    const source = new VolumeSliceSource(
      fakeVolume(
        [
          [8, 8, 4],
          [4, 4, 2],
        ],
        { calls },
      ),
      { axis: 'z', index: 2, tileSize: 2 },
    )
    await source.intensityRange({ x0: 0, y0: 0, x1: 7, y1: 7 }, 1)
    expect(calls[0]).toMatchObject({
      levelIndex: 1,
      texOrigin: [0, 0, 1],
      texDims: [4, 4, 1],
    })
    expect(
      await source.intensityRange({ x0: 2, y0: 2, x1: 2, y1: 2 }),
    ).toBeNull()
  })
})
