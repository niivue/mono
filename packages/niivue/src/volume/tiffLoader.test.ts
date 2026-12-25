import { describe, expect, test } from 'bun:test'
import { parseTiff } from './tiff'
import { buildMultiIfd, chainTiffs } from './tiffBuilders'
import { tiffVolumesFrom } from './tiffLoader'
import { describeTiff, type TiffSource } from './tiffVolume'

// XYCZT with SizeZ=1, so plane index === channel index and each synthetic
// plane is filled with its own channel number. Only `nuclei` states a colour
// (OME RGBA int 65535 = blue); the other two must fall back to the palette.
const OME_THREE_CHANNEL = `<OME><Image Name="three channel">
  <Pixels SizeX="2" SizeY="1" SizeZ="1" SizeC="3" SizeT="1"
    DimensionOrder="XYCZT" Type="uint8">
    <Channel Name="nuclei" Color="65535"/>
    <Channel Name="membrane"/>
    <Channel Name="mito"/>
  </Pixels></Image></OME>`

function threeChannelSource(): TiffSource {
  return describeTiff(parseTiff(buildMultiIfd(3, OME_THREE_CHANNEL, 2, 1)))
}

async function fileVoxels(file: File): Promise<Uint8Array> {
  const buffer = await file.arrayBuffer()
  return new Uint8Array(buffer.slice(352))
}

describe('tiffVolumesFrom', () => {
  test('defaults to every channel, in file order', async () => {
    const volumes = await tiffVolumesFrom(threeChannelSource())
    expect(volumes.map((v) => v.name)).toEqual(['nuclei', 'membrane', 'mito'])
    // The stated colour wins for channel 0; unstated channels take the
    // palette entry for their position.
    expect(volumes.map((v) => v.colormap)).toEqual(['blue', 'violet', 'cyan'])
    expect(volumes.every((v) => v.isOrientationUnknown)).toBe(true)
  })

  test('colormap order follows the requested list, not the file', async () => {
    const volumes = await tiffVolumesFrom(threeChannelSource(), {
      channels: [2, 0],
    })
    expect(volumes.map((v) => v.name)).toEqual(['mito', 'nuclei'])
    // `mito` states no colour and is FIRST in the request, so it takes
    // palette entry 0; `nuclei` keeps its stated blue.
    expect(volumes.map((v) => v.colormap)).toEqual(['green', 'blue'])
    // Each volume decodes its own channel's planes.
    expect(Array.from(await fileVoxels(volumes[0].url as File))).toEqual([2, 2])
    expect(Array.from(await fileVoxels(volumes[1].url as File))).toEqual([0, 0])
    expect((volumes[0].url as File).name).toBe('mito.nii')
  })

  test('a time series decodes other timepoints on demand', async () => {
    // XYCZT, 2 channels x 3 times: plane index = c + 2t.
    const xml = OME_THREE_CHANNEL.replace(
      'SizeC="3" SizeT="1"',
      'SizeC="2" SizeT="3"',
    )
    const source = describeTiff(parseTiff(buildMultiIfd(6, xml, 2, 1)))
    const volumes = await tiffVolumesFrom(source, { timepoint: 1 })
    expect(Array.from(await fileVoxels(volumes[1].url as File))).toEqual([3, 3])
    const [a, b] = volumes.map((v) => v.frameSource)
    expect([b?.count, b?.frame, a?.group === b?.group]).toEqual([3, 1, true])
    const next = await b?.load(2, new AbortController().signal)
    expect(Array.from(next ?? [])).toEqual([5, 5])
  })

  test('offers only the timepoints a cut-off file holds whole', async () => {
    // 2 slices x 3 times, cut off after 5 of 6 planes.
    const xml = OME_THREE_CHANNEL.replace(
      'SizeZ="1" SizeC="3" SizeT="1"',
      'SizeZ="2" SizeC="1" SizeT="3"',
    )
    for (const text of [xml, 'ImageJ=1.54f\nimages=6\nslices=2\nframes=3\n']) {
      const source = describeTiff(parseTiff(buildMultiIfd(5, text, 2, 1)))
      const [volume] = await tiffVolumesFrom(source)
      expect(volume.frameSource?.count).toBe(2)
      await expect(tiffVolumesFrom(source, { timepoint: 2 })).rejects.toThrow(
        'timepoint 2 is out of range (file has 2)',
      )
    }
  })

  test('one file of a channel-split set keeps its timepoints', async () => {
    // XYZTC, 2 slices x 3 times; this file holds only channel 0's 6 planes.
    const xml = OME_THREE_CHANNEL.replace(
      'SizeZ="1" SizeC="3" SizeT="1"',
      'SizeZ="2" SizeC="2" SizeT="3"',
    ).replace('XYCZT', 'XYZTC')
    const source = describeTiff(parseTiff(buildMultiIfd(6, xml, 2, 1)))
    const [volume] = await tiffVolumesFrom(source, {
      channels: [0],
      timepoint: 2,
    })
    expect(Array.from(await fileVoxels(volume.url as File))).toEqual([
      4, 4, 5, 5,
    ])
    expect(volume.frameSource?.count).toBe(3)
  })

  test('a cut-off first timepoint gives channels of one depth', async () => {
    // 3 slices x 2 channels, cut off after 5 planes: channel 1 lacks a slice.
    const xml = OME_THREE_CHANNEL.replace(
      'SizeZ="1" SizeC="3" SizeT="1"',
      'SizeZ="3" SizeC="2" SizeT="2"',
    )
    const source = describeTiff(parseTiff(buildMultiIfd(5, xml, 2, 1)))
    const files = (await tiffVolumesFrom(source)).map((v) => v.url as File)
    expect(await Promise.all(files.map(fileVoxels))).toEqual([
      new Uint8Array([0, 0, 2, 2]),
      new Uint8Array([1, 1, 3, 3]),
    ])
  })

  test('refuses a timepoint of another size', async () => {
    const xml = OME_THREE_CHANNEL.replace(
      'SizeC="3" SizeT="1"',
      'SizeC="1" SizeT="2"',
    )
    const source = describeTiff(
      parseTiff(
        chainTiffs([
          buildMultiIfd(1, xml, 4, 2),
          buildMultiIfd(1, undefined, 2, 4),
        ]),
      ),
    )
    const [volume] = await tiffVolumesFrom(source)
    await expect(
      volume.frameSource?.load(1, new AbortController().signal),
    ).rejects.toThrow('different layout')
  })

  for (const channels of [[5], [-1], [1.5]]) {
    test(`rejects channel list ${JSON.stringify(channels)} before any decode`, async () => {
      await expect(
        tiffVolumesFrom(threeChannelSource(), { channels }),
      ).rejects.toThrow(/out of range/)
    })
  }
})
