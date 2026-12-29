import { decodeXmlEntities, parseAttributes, parseXml } from '@niivue/niivue'
import {
  emissionColor,
  indexOf,
  type PlateFiles,
  type PlateIndex,
  placeOf,
  scan,
} from './plate'
import { nodesNamed } from './xml'

/**
 * Yokogawa CellVoyager: `MeasurementData.mlf` lists each TIFF,
 * `MeasurementDetail.mrf` beside it the plate and the channels.
 */
export async function indexYokogawa(files: PlateFiles): Promise<PlateIndex> {
  const [data, detail] = await Promise.all(
    [files.name, 'MeasurementDetail.mrf'].map(async (name) =>
      (await files.read(name)).text(),
    ),
  )
  if (!/<\/(\w+:)?MeasurementData>\s*$/.test(data.slice(-99)))
    throw new Error(`${files.name} is cut short or not from a Yokogawa`)
  const [about] = parseXml(detail).children.filter(
    (node) => node.tag === 'MeasurementDetail',
  )
  if (!about) throw new Error('MeasurementDetail.mrf is not a Yokogawa file')
  const index: PlateIndex = {
    name:
      nodesNamed(about, 'MeasurementSamplePlate')[0]?.attributes['bts:Name'] ??
      '',
    rows: Number(about.attributes['bts:RowCount']),
    columns: Number(about.attributes['bts:ColumnCount']),
    channels: new Map(),
    planes: [],
  }
  for (const { attributes } of nodesNamed(about, 'MeasurementChannel')) {
    const number = (name: string) => Number(attributes[`bts:${name}`])
    const id = number('Ch')
    // The filter is named only in that of the shading image: SC_BP525-50_...
    const [, center, width] =
      /BP(\d+)[-/](\d+)/.exec(
        attributes['bts:ShadingCorrectionSource'] ?? '',
      ) ?? []
    const pixel = [
      number('HorizontalPixelDimension'),
      number('VerticalPixelDimension'),
    ] as [number, number]
    index.channels.set(id, {
      name: `Channel ${id}${center ? ` (${center}/${width} nm)` : ''}`,
      color: emissionColor(Number(center)),
      isBrightfield: false,
      size: [number('HorizontalPixels'), number('VerticalPixels')],
      pixelUm: pixel.every((n) => n > 0) ? pixel : null,
    })
  }
  await scan(
    data,
    /<(?:\w+:)?MeasurementRecord\b([^<>]*)>([^<]*)</g,
    ([, inside, text]) => {
      const of = parseAttributes(inside)
      const number = (name: string) => Number(of[`bts:${name}`])
      const id = number('Ch')
      const channel = index.channels.get(id)
      const type = of['bts:Type']
      if (!channel && type === 'IMG')
        throw new Error('This version of the Yokogawa index is not supported')
      // Its actions are named 2D, BF2D, BF3D...
      if (
        of['bts:Action']?.startsWith('BF') &&
        channel &&
        !channel.isBrightfield
      ) {
        channel.isBrightfield = true
        channel.name = `Channel ${id} (brightfield)`
        channel.color = [255, 255, 255]
      }
      index.planes.push({
        row: number('Row') - 1,
        column: number('Column') - 1,
        field: number('FieldIndex'),
        channel: id,
        z: indexOf(of['bts:ZIndex']),
        t: indexOf(of['bts:TimePoint']),
        file: decodeXmlEntities(text.trim()),
        zUm: number('Z'),
        position: placeOf(of['bts:X'], of['bts:Y']),
        ...(type !== 'IMG' && { problem: `recorded as "${type}"` }),
      })
    },
  )
  return index
}
