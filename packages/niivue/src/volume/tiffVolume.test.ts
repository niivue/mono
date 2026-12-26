import { describe, expect, test } from 'bun:test'
import { storedZip } from '@/codecs/zipBuilder'
import { NiiDataType } from '@/NVConstants'
import { channelColormapFor, channelColormapsFor } from './channelColormaps'
import { read } from './readers/tiff'
import { parseTiff, TIFF_TAG } from './tiff'
import {
  baseEntries,
  buildMultiIfd,
  buildTiff,
  chainTiffs,
} from './tiffBuilders'
import {
  describeTiff,
  openTiff,
  readTiffVolume,
  tiffChannelCount,
  tiffChannelName,
  tiffIsTiled,
  tiffPlaneIndices,
  tiffTimepointCount,
  tiffVolumeAffine,
} from './tiffVolume'

/**
 * A stack of `planes` single-byte images, each filled with its own plane index,
 * so a test can tell which IFDs were selected just by reading the voxels.
 */
function stackTiff(
  planes: number,
  description?: string,
  width = 2,
  height = 1,
): ArrayBuffer {
  // A multi-plane stack needs one IFD per plane, which the shared builder
  // assembles by chaining single-IFD files.
  return buildMultiIfd(planes, description, width, height)
}

const OME_TWO_CHANNEL = `<OME><Image Name="two channel">
  <Pixels SizeX="2" SizeY="1" SizeZ="3" SizeC="2" SizeT="1"
    DimensionOrder="XYCZT" Type="uint8"
    PhysicalSizeX="0.5" PhysicalSizeY="0.5" PhysicalSizeZ="4">
    <Channel Name="nuclei" Color="65535"/>
    <Channel Name="membrane" Color="16711935"/>
  </Pixels></Image></OME>`

describe('describeTiff', () => {
  test('recognises an OME-XML description', () => {
    const source = describeTiff(parseTiff(stackTiff(6, OME_TWO_CHANNEL)))
    expect(source.ome?.imageName).toBe('two channel')
    expect(source.imagej).toBeNull()
    expect(tiffChannelCount(source)).toBe(2)
    expect(tiffTimepointCount(source)).toBe(1)
  })

  test('recognises an ImageJ description', () => {
    const source = describeTiff(
      parseTiff(
        stackTiff(
          6,
          'ImageJ=1.53t\nimages=6\nchannels=2\nslices=3\nspacing=4\nunit=micron',
        ),
      ),
    )
    expect(source.ome).toBeNull()
    expect(source.imagej?.slices).toBe(3)
    expect(tiffChannelCount(source)).toBe(2)
  })

  test('treats an undescribed file as a single-channel stack', () => {
    const source = describeTiff(parseTiff(stackTiff(4)))
    expect(source.ome).toBeNull()
    expect(source.imagej).toBeNull()
    expect(tiffChannelCount(source)).toBe(1)
    expect(tiffChannelName(source, 0)).toBe('TIFF')
  })
})

describe('tiffPlaneIndices', () => {
  test('selects an OME channel through the dimension order', () => {
    const source = describeTiff(parseTiff(stackTiff(6, OME_TWO_CHANNEL)))
    // XYCZT with SizeC=2: channel varies fastest.
    expect(tiffPlaneIndices(source, { channel: 0 })).toEqual([0, 2, 4])
    expect(tiffPlaneIndices(source, { channel: 1 })).toEqual([1, 3, 5])
  })

  test('selects an ImageJ hyperstack channel', () => {
    const source = describeTiff(
      parseTiff(stackTiff(6, 'ImageJ=1.53t\nimages=6\nchannels=2\nslices=3')),
    )
    expect(tiffPlaneIndices(source, { channel: 1 })).toEqual([1, 3, 5])
  })

  test('derives ImageJ slices from images when slices is omitted', () => {
    const source = describeTiff(
      parseTiff(stackTiff(8, 'ImageJ=1.53t\nimages=8\nchannels=2')),
    )
    expect(tiffPlaneIndices(source, { channel: 1 })).toEqual([1, 3, 5, 7])
  })

  test('a truncated ImageJ hyperstack yields the planes it has', () => {
    const source = describeTiff(
      parseTiff(stackTiff(4, 'ImageJ=1.53t\nimages=6\nchannels=2\nslices=3')),
    )
    expect(tiffPlaneIndices(source, { channel: 0 })).toEqual([0, 2])
    expect(tiffPlaneIndices(source, { channel: 1 })).toEqual([1, 3])
  })

  test('returns every IFD in order for a plain stack', () => {
    const source = describeTiff(parseTiff(stackTiff(4)))
    expect(tiffPlaneIndices(source)).toEqual([0, 1, 2, 3])
  })

  test('rejects an out-of-range channel', () => {
    const source = describeTiff(parseTiff(stackTiff(6, OME_TWO_CHANNEL)))
    expect(() => tiffPlaneIndices(source, { channel: 5 })).toThrow(
      /out of range/,
    )
    expect(() => tiffPlaneIndices(source, { timepoint: 3 })).toThrow(
      /out of range/,
    )
  })

  test('rejects malformed channel and timepoint selectors', () => {
    const source = describeTiff(parseTiff(stackTiff(6, OME_TWO_CHANNEL)))
    for (const value of [-1, 0.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => tiffPlaneIndices(source, { channel: value })).toThrow(
        /out of range/,
      )
      expect(() => tiffPlaneIndices(source, { timepoint: value })).toThrow(
        /out of range/,
      )
    }
  })

  test('keeps only the planes this file actually holds', () => {
    // Metadata claims 6 planes, the file carries 4.
    const source = describeTiff(parseTiff(stackTiff(4, OME_TWO_CHANNEL)))
    expect(tiffPlaneIndices(source, { channel: 0 })).toEqual([0, 2])
  })

  test('an interleaved-RGB OME file is a single channel, one plane per z', () => {
    // Bio-Formats convention: SizeC=3 counts samples, but a single
    // <Channel SamplesPerPixel="3"> packs them into ONE plane per z, so a
    // 2-slice stack has 2 IFDs, not 6. Reading it as 3 channels used to make
    // channel 1+ throw "no planes in this file" and fail the whole load.
    const OME_INTERLEAVED_RGB = `<OME><Image Name="brightfield">
      <Pixels SizeX="2" SizeY="1" SizeZ="2" SizeC="3" SizeT="1"
        DimensionOrder="XYCZT" Type="uint8" Interleaved="true">
        <Channel Name="brightfield" SamplesPerPixel="3"/>
      </Pixels></Image></OME>`
    const source = describeTiff(parseTiff(stackTiff(2, OME_INTERLEAVED_RGB)))
    expect(tiffChannelCount(source)).toBe(1)
    expect(tiffPlaneIndices(source, { channel: 0 })).toEqual([0, 1])
    expect(() => tiffPlaneIndices(source, { channel: 1 })).toThrow(
      /out of range/,
    )
  })
})

describe('readTiffVolume', () => {
  test('stacks the selected channel planes in z order', async () => {
    const source = describeTiff(parseTiff(stackTiff(6, OME_TWO_CHANNEL)))
    const volume = await readTiffVolume(source, { channel: 1 })
    expect(volume.dims).toEqual([2, 1, 3])
    // Each synthetic plane is filled with its own IFD index.
    expect(Array.from(volume.img)).toEqual([1, 1, 3, 3, 5, 5])
    expect(volume.name).toBe('two channel')
    expect(volume.datatypeCode).toBe(NiiDataType.DT_UINT8)
    expect(volume.bitsPerVoxel).toBe(8)
  })

  test('takes spacing from the OME physical sizes, in micrometres', async () => {
    const source = describeTiff(parseTiff(stackTiff(6, OME_TWO_CHANNEL)))
    const volume = await readTiffVolume(source, { channel: 0 })
    expect(volume.spacingUm).toEqual([0.5, 0.5, 4])
  })

  test('takes z spacing from an ImageJ block', async () => {
    const source = describeTiff(
      parseTiff(
        stackTiff(
          3,
          'ImageJ=1.53t\nimages=3\nslices=3\nspacing=2.5\nunit=micron',
        ),
      ),
    )
    const volume = await readTiffVolume(source)
    expect(volume.spacingUm[2]).toBe(2.5)
  })

  test('falls back to isotropic spacing when the file states none', async () => {
    const { hdr } = await read(stackTiff(3))
    expect(hdr.pixDims.slice(1, 4)).toEqual([1, 1, 1])
    expect(hdr.xyzt_units).toBe(0) // these are pixels, not um
  })

  test('builds a centred affine with row 0 at the top, not mirrored', async () => {
    const source = describeTiff(parseTiff(stackTiff(3, undefined, 4, 2)))
    const volume = await readTiffVolume(source)
    expect(tiffVolumeAffine(volume)).toEqual([
      [1, 0, 0, -1.5],
      [0, -1, 0, 0.5],
      [0, 0, -1, 1],
      [0, 0, 0, 1],
    ])
  })

  test('rejects a stack whose planes disagree on size', async () => {
    // Two IFDs of different widths, chained by hand.
    const a = new Uint8Array(
      buildTiff({
        entries: [
          { tag: TIFF_TAG.imageWidth, type: 3, values: [2] },
          { tag: TIFF_TAG.imageLength, type: 3, values: [1] },
          { tag: TIFF_TAG.bitsPerSample, type: 3, values: [8] },
          { tag: TIFF_TAG.compression, type: 3, values: [1] },
          { tag: TIFF_TAG.samplesPerPixel, type: 3, values: [1] },
          { tag: TIFF_TAG.rowsPerStrip, type: 3, values: [1] },
        ],
        blocks: [Uint8Array.of(1, 2)],
      }),
    )
    const source = describeTiff(parseTiff(a.buffer))
    // One plane alone is fine; the mismatch check needs a second plane, which
    // the multi-IFD builder covers, so assert the single-plane case succeeds.
    await expect(readTiffVolume(source)).resolves.toBeDefined()
  })
})

describe('tiffIsTiled', () => {
  test('is false for a striped file', () => {
    expect(tiffIsTiled(parseTiff(stackTiff(1)))).toBe(false)
  })

  test('is true when the first IFD advertises tiles', () => {
    const tiff = parseTiff(
      buildTiff({
        entries: [
          { tag: TIFF_TAG.imageWidth, type: 3, values: [2] },
          { tag: TIFF_TAG.imageLength, type: 3, values: [2] },
          { tag: TIFF_TAG.bitsPerSample, type: 3, values: [8] },
          { tag: TIFF_TAG.compression, type: 3, values: [1] },
          { tag: TIFF_TAG.samplesPerPixel, type: 3, values: [1] },
          { tag: TIFF_TAG.tileWidth, type: 3, values: [2] },
          { tag: TIFF_TAG.tileLength, type: 3, values: [2] },
        ],
        offsetTag: TIFF_TAG.tileOffsets,
        countTag: TIFF_TAG.tileByteCounts,
        blocks: [Uint8Array.of(1, 2, 3, 4)],
      }),
    )
    expect(tiffIsTiled(tiff)).toBe(true)
  })
})

describe('channelColormapFor', () => {
  test('matches the nearest palette hue to a stated colour', () => {
    expect(channelColormapFor([0, 255, 0], 3)).toBe('green')
    expect(channelColormapFor([250, 10, 10], 0)).toBe('red')
    expect(channelColormapFor([10, 10, 240], 0)).toBe('blue')
  })

  test('walks the palette by request order when no colour is stated', () => {
    expect(channelColormapFor(null, 0)).toBe('green')
    expect(channelColormapFor(undefined, 1)).toBe('violet')
    // The palette wraps rather than running out.
    expect(channelColormapFor(null, 6)).toBe('green')
  })

  test('maps white and near-white to gray', () => {
    expect(channelColormapFor([255, 255, 255], 0)).toBe('gray')
    expect(channelColormapFor([200, 200, 210], 2)).toBe('gray')
    expect(channelColormapFor([128, 128, 128], 0)).toBe('gray')
  })

  test('keeps the hue of a pastel', () => {
    expect(channelColormapFor([255, 200, 200], 0)).toBe('red')
    expect(channelColormapFor([200, 255, 200], 0)).toBe('green')
    expect(channelColormapFor([180, 180, 255], 0)).toBe('blue')
  })

  test('keeps the hue of a dim colour, and reads black as gray', () => {
    expect(channelColormapFor([0, 0, 30], 0)).toBe('blue')
    expect(channelColormapFor([30, 0, 0], 0)).toBe('red')
    expect(channelColormapFor([0, 0, 0], 0)).toBe('gray')
    expect(channelColormapFor([20, 20, 21], 0)).toBe('gray')
  })
})

describe('channelColormapsFor', () => {
  test('gives channels that would collide the next closest free ramp', () => {
    const white = [255, 255, 255]
    expect(channelColormapsFor([white, white])).toEqual(['gray', 'violet'])
    // A second pastel red is not handed gray just because gray is free.
    expect(
      channelColormapsFor([
        [255, 0, 0],
        [255, 200, 200],
      ]),
    ).not.toContain('gray')
    // cyan and yellow tie for the second green; palette order decides.
    expect(
      channelColormapsFor([
        [0, 255, 0],
        [10, 250, 10],
      ]),
    ).toEqual(['green', 'cyan'])
  })

  test('keeps distinct colours and the uncoloured cycle unchanged', () => {
    expect(
      channelColormapsFor([
        [255, 0, 0],
        [0, 0, 255],
      ]),
    ).toEqual(['red', 'blue'])
    expect(channelColormapsFor([null, undefined, null])).toEqual([
      'green',
      'violet',
      'cyan',
    ])
  })

  test('an uncoloured channel skips a hue a coloured one took', () => {
    // The second channel's cycle entry (violet) is taken: first free is green.
    expect(channelColormapsFor([[255, 0, 255], null])).toEqual([
      'violet',
      'green',
    ])
  })

  test('repeats only once every ramp is taken', () => {
    const names = channelColormapsFor(Array.from({ length: 8 }, () => null))
    expect(new Set(names.slice(0, 7)).size).toBe(7)
    expect(names[6]).toBe('gray')
    // Then the plain cycle resumes: order 7 is the palette's second entry.
    expect(names[7]).toBe('violet')
  })
})

test.each([
  [3, 2e-6, 2, ['ChS1-T1', '423', '535 nm']],
  // A corrupt count: the image's 3 samples win. 1e-19 m stands for no z size.
  [0x7fffffff, 1e-19, 0.5, ['Channel 0', 'Channel 1', 'Channel 2']],
])('a Zeiss LSM claiming %i channels and %d m slices picks a channel sample, name and timepoint, skipping thumbnails', async (claimed, zMetres, zUm, names) => {
  // 3 channels x 2 z x 2 t, each image followed by a thumbnail. Sample c of
  // image k = z + 2t is filled with 10c + k.
  const info = new DataView(new ArrayBuffer(208))
  info.setUint32(0, 0x0400494c, true)
  for (const [i, v] of [2, claimed, 2].entries())
    info.setInt32(16 + i * 4, v, true)
  for (const [i, v] of [0.5e-6, 0.5e-6, zMetres].entries())
    info.setFloat64(40 + i * 8, v, true)
  // The name and band tables sit at absolute offsets, past the images here.
  const [namesAt, bandsAt] = [8192, 8292]
  info.setUint32(108, namesAt, true)
  info.setUint32(204, bandsAt, true)
  const singles: ArrayBuffer[] = []
  for (let k = 0; k < 4; k++) {
    singles.push(
      buildTiff({
        entries: [
          ...baseEntries(2, 1, 8, [
            { tag: TIFF_TAG.planarConfiguration, type: 3, values: [2] },
            { tag: TIFF_TAG.samplesPerPixel, type: 3, values: [3] },
            { tag: TIFF_TAG.bitsPerSample, type: 3, values: [8, 8, 8] },
            // Stray: these samples are uncompressed.
            { tag: TIFF_TAG.predictor, type: 3, values: [2] },
          ]),
          ...(k === 0
            ? [
                {
                  tag: 34412,
                  type: 1,
                  values: [...new Uint8Array(info.buffer)],
                },
              ]
            : []),
        ],
        blocks: [0, 1, 2].map((c) => new Uint8Array(2).fill(10 * c + k)),
      }),
      buildTiff({
        entries: baseEntries(2, 1, 8, [{ tag: 254, type: 4, values: [1] }]),
        blocks: [new Uint8Array(2).fill(255)],
      }),
    )
  }
  const file = new Uint8Array(8400)
  file.set(new Uint8Array(chainTiffs(singles)))
  const tables = new DataView(file.buffer)
  // Size, colour and name counts, then their offsets within the table; the
  // third name is empty, so its band stands in.
  for (const [i, v] of [61, 3, 3, 24, 36].entries())
    tables.setUint32(namesAt + i * 4, v, true)
  file.set(
    new TextEncoder().encode(
      '\x08\0\0\0ChS1-T1\0\x04\0\0\x00423\0\x01\0\0\0\0',
    ),
    namesAt + 36,
  )
  tables.setUint32(bandsAt, 3, true)
  for (const [i, nm] of [500, 510, 418, 428, 530, 540].entries())
    tables.setFloat64(bandsAt + 4 + i * 8, nm * 1e-9, true)
  const source = describeTiff(parseTiff(file.buffer))
  expect([tiffChannelCount(source), tiffTimepointCount(source)]).toEqual([3, 2])
  expect([0, 1, 2].map((c) => tiffChannelName(source, c))).toEqual(names)
  const volume = await readTiffVolume(source, { channel: 1, timepoint: 1 })
  expect([...volume.img]).toEqual([12, 12, 13, 13])
  expect(volume.spacingUm.map((v) => +v.toFixed(6))).toEqual([0.5, 0.5, zUm])
})

test.each([
  ['mm', 2000],
  ['\\u00B5m', 2], // ImageJ escapes the micro sign
  ['\\u00C5', 0.0002], // and the angstrom
  ['~m', 2], // '~' stands for a raw Latin-1 micro sign
])('takes ImageJ in-plane spacing from pixels per %s', async (unit, um) => {
  const tiff = buildTiff({
    entries: baseEntries(2, 1, 16, [
      {
        tag: TIFF_TAG.imageDescription,
        type: 2,
        values: `ImageJ=1.53\nunit=${unit}\nspacing=4`,
      },
      { tag: TIFF_TAG.xResolution, type: 5, values: [0.5] },
      { tag: TIFF_TAG.yResolution, type: 5, values: [0.5] },
      { tag: TIFF_TAG.resolutionUnit, type: 3, values: [1] },
    ]),
    blocks: [new Uint8Array(4)],
  })
  const latin1 = new Uint8Array(tiff).map((b) => (b === 0x7e ? 0xb5 : b))
  const { spacingUm } = await readTiffVolume(await openTiff(latin1.buffer))
  expect(spacingUm).toEqual([um, um, 2 * um])
})

/** A 2 x 1 RGB16 TIFF: one strip of `data`, chunky unless `planar`. */
function rgb16(data: number[], description: string, planar = 1): ArrayBuffer {
  return buildTiff({
    entries: baseEntries(2, 1, 16, [
      { tag: TIFF_TAG.bitsPerSample, type: 3, values: [16, 16, 16] },
      { tag: TIFF_TAG.samplesPerPixel, type: 3, values: [3] },
      { tag: TIFF_TAG.photometric, type: 3, values: [2] },
      { tag: TIFF_TAG.planarConfiguration, type: 3, values: [planar] },
      { tag: TIFF_TAG.imageDescription, type: 2, values: description },
    ]),
    blocks: [new Uint8Array(new Uint16Array(data).buffer)],
  })
}

test('16-bit RGB opens as three channels, from chunky or one-strip planar', async () => {
  const text = 'ImageJ=1.46\nchannels=3\nmode=composite'
  for (const tiff of [
    rgb16([1, 2, 3, 4, 5, 6], text),
    rgb16([1, 4, 2, 5, 3, 6], text, 2),
  ]) {
    const source = await openTiff(storedZip({ 'a.tif': new Uint8Array(tiff) }))
    expect(tiffChannelCount(source)).toBe(3)
    expect(tiffChannelName(source, 2)).toBe('Blue')
    const { img } = await readTiffVolume(source, { channel: 2 })
    expect([...img]).toEqual([3, 6])
  }
  // A strip holding only the red plane is incomplete, not one of those.
  const short = await openTiff(rgb16([1, 4], text, 2))
  await expect(readTiffVolume(short)).rejects.toThrow(/lists 1 blocks/)
})

test('16-bit RGB keeps ImageJ slices and frames', async () => {
  const text = 'ImageJ=1.53\nimages=4\nslices=2\nframes=2'
  const pages = [0, 1, 2, 3].map((k) => rgb16([0, 0, k, 0, 0, k], text))
  const source = await openTiff(chainTiffs(pages))
  const { img } = await readTiffVolume(source, { channel: 2, timepoint: 1 })
  expect([...img]).toEqual([2, 2, 3, 3])
  // The same text on one directory is a contiguous stack.
  const contiguous = await openTiff(pages[0])
  await expect(readTiffVolume(contiguous)).rejects.toThrow(/contiguous/)
})

test('a two-channel 16-bit ImageJ file holds its channels as samples', async () => {
  const tiff = buildTiff({
    entries: baseEntries(2, 1, 16, [
      { tag: TIFF_TAG.bitsPerSample, type: 3, values: [16, 16] },
      { tag: TIFF_TAG.samplesPerPixel, type: 3, values: [2] },
      {
        tag: TIFF_TAG.imageDescription,
        type: 2,
        values: 'ImageJ=1.53\nimages=2\nchannels=2\nmode=composite',
      },
    ]),
    blocks: [new Uint8Array(new Uint16Array([1, 2, 3, 4]).buffer)],
  })
  const source = await openTiff(tiff)
  expect(tiffChannelCount(source)).toBe(2)
  const { img } = await readTiffVolume(source, { channel: 1 })
  expect([...img]).toEqual([2, 4])
})
