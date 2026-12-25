import {
  emissionColor,
  isGenericName,
  isHarmony,
  type PlateFiles,
  type PlateIndex,
  placeOf,
  scan,
} from './plate'
import { unescapeXml } from './xml'

/** `parseXml` would build a million nodes: the index of a full plate is 50 MB. */
const reader = (tag: string) => {
  const pattern = new RegExp(`<${tag}\\b[^>]*>([^<]*)<`)
  return (xml: string) => pattern.exec(xml)?.[1].trim() ?? ''
}
const field = {
  url: reader('URL'),
  state: reader('State'),
  row: reader('Row'),
  column: reader('Col'),
  field: reader('FieldID'),
  plane: reader('PlaneID'),
  time: reader('TimepointID'),
  channel: reader('ChannelID'),
  channelName: reader('ChannelName'),
  channelType: reader('ChannelType'),
  emission: reader('MainEmissionWavelength'),
  width: reader('ImageSizeX'),
  height: reader('ImageSizeY'),
  pixelWidth: reader('ImageResolutionX'),
  pixelHeight: reader('ImageResolutionY'),
  x: reader('PositionX'),
  y: reader('PositionY'),
  z: reader('PositionZ'),
}
const plate = {
  name: reader('Name'),
  rows: reader('PlateRows'),
  columns: reader('PlateColumns'),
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
    name: unescapeXml(plate.name(head)),
    rows: Number(plate.rows(head)),
    columns: Number(plate.columns(head)),
    channels: new Map(),
    planes: [],
  }
  const maps = channelMaps(xml)
  await scan(xml, IMAGE, ([image]) => {
    const channel = Number(field.channel(image))
    if (!index.channels.has(channel)) {
      // The image first: what it says itself counts.
      const about = image + (maps.get(channel) ?? '')
      const size: [number, number] = [
        Number(field.width(about)),
        Number(field.height(about)),
      ]
      const pixel: [number, number] = [
        Number(field.pixelWidth(about)) * 1e6,
        Number(field.pixelHeight(about)) * 1e6,
      ]
      if (![...size, ...pixel].every((n) => n > 0) || !field.url(image))
        throw new Error(
          'This version of the Opera Phenix index is not supported',
        )
      const isBrightfield = field.channelType(about) === 'Brightfield'
      index.channels.set(channel, {
        name: unescapeXml(field.channelName(about)) || `Channel ${channel}`,
        color: isBrightfield
          ? [255, 255, 255]
          : emissionColor(Number(field.emission(about))),
        isBrightfield,
        size,
        pixelUm: pixel,
      })
    }
    const state = field.state(image)
    const place = placeOf(field.x(image), field.y(image))
    index.planes.push({
      row: Number(field.row(image)) - 1,
      column: Number(field.column(image)) - 1,
      field: Number(field.field(image)),
      channel,
      z: Number(field.plane(image)),
      t: Number(field.time(image)),
      file: unescapeXml(field.url(image)),
      zUm: Number(field.z(image)) * 1e6,
      position: place && [place[0] * 1e6, place[1] * 1e6],
      ...(state !== 'Ok' && { problem: `recorded as "${state}"` }),
    })
  })
  return index
}
