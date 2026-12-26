import { decodeXmlEntities } from '@niivue/niivue'
import {
  emissionColor,
  indexOf,
  isGenericName,
  isHarmony,
  type PlateFiles,
  type PlateIndex,
  placeOf,
  scan,
} from './plate'

const patterns = new Map<string, RegExp>()
/**
 * The text of the first `tag` in `xml`. `parseXml` would build a million nodes:
 * the index of a full plate is 50 MB.
 */
function read(xml: string, tag: string) {
  const pattern = patterns.get(tag) ?? new RegExp(`<${tag}\\b[^>]*>([^<]*)<`)
  patterns.set(tag, pattern)
  return pattern.exec(xml)?.[1].trim() ?? ''
}

/**
 * `<Image id="..." />` only refers to one. The body stops at the next `<Image`:
 * a lazy match up to `</Image>` scans to the end for each tag never closed.
 */
const IMAGE = /<Image\b[^<>]*(?<!\/)>[^<]*(?:<(?!\/?Image\b)[^<]*)*<\/Image>/g

/**
 * What `Maps` says of each channel, as XML. One map holds the names and sizes,
 * others corrections under the same IDs.
 */
function channelMaps(xml: string) {
  const maps = new Map<number, string>()
  const start = xml.indexOf('<Maps')
  const end = xml.indexOf('</Maps>', start)
  if (start < 0 || end < 0) return maps
  for (const entry of xml.slice(start, end).split('<Entry')) {
    const id = /^[^>]*\sChannelID="(\d+)"/.exec(entry)?.[1]
    if (id) maps.set(Number(id), (maps.get(Number(id)) ?? '') + entry)
  }
  return maps
}

/**
 * Opera Phenix (Harmony): the index lists each TIFF. Lengths are in meters.
 * `Index.idx.xml` describes the channel in every image, `Index.xml` (Harmony 6
 * and 7) only in `Maps`.
 */
export async function indexPhenix(files: PlateFiles): Promise<PlateIndex> {
  const xml = await (await files.read(files.name)).text()
  if (
    !xml.trimEnd().endsWith('</EvaluationInputData>') ||
    (isGenericName(files.name) && !isHarmony(xml.slice(0, 1024)))
  )
    throw new Error(`${files.name} is cut short or not from an Opera Phenix`)
  const head = xml.slice(0, xml.indexOf('<Well'))
  const index: PlateIndex = {
    name: decodeXmlEntities(read(head, 'Name')),
    rows: Number(read(head, 'PlateRows')),
    columns: Number(read(head, 'PlateColumns')),
    channels: new Map(),
    planes: [],
  }
  const maps = channelMaps(xml)
  await scan(xml, IMAGE, ([image]) => {
    const channel = Number(read(image, 'ChannelID'))
    if (!index.channels.has(channel)) {
      // The image first: what it says itself counts.
      const about = image + (maps.get(channel) ?? '')
      const pair = (tag: string, scale = 1): [number, number] => [
        Number(read(about, `${tag}X`)) * scale,
        Number(read(about, `${tag}Y`)) * scale,
      ]
      const size = pair('ImageSize')
      const pixel = pair('ImageResolution', 1e6)
      if (![...size, ...pixel].every((n) => n > 0) || !read(image, 'URL'))
        throw new Error(
          'This version of the Opera Phenix index is not supported',
        )
      const isBrightfield = read(about, 'ChannelType') === 'Brightfield'
      index.channels.set(channel, {
        name:
          decodeXmlEntities(read(about, 'ChannelName')) || `Channel ${channel}`,
        color: isBrightfield
          ? [255, 255, 255]
          : emissionColor(Number(read(about, 'MainEmissionWavelength'))),
        isBrightfield,
        size,
        pixelUm: pixel,
      })
    }
    const state = read(image, 'State')
    const place = placeOf(read(image, 'PositionX'), read(image, 'PositionY'))
    index.planes.push({
      row: Number(read(image, 'Row')) - 1,
      column: Number(read(image, 'Col')) - 1,
      field: Number(read(image, 'FieldID')),
      channel,
      z: indexOf(read(image, 'PlaneID')),
      t: indexOf(read(image, 'TimepointID')),
      file: decodeXmlEntities(read(image, 'URL')),
      zUm: Number(read(image, 'PositionZ')) * 1e6,
      position: place && [place[0] * 1e6, place[1] * 1e6],
      ...(state !== 'Ok' && { problem: `recorded as "${state}"` }),
    })
  })
  return index
}
