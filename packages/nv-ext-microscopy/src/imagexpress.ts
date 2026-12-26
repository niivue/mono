import {
  decodeXmlEntities,
  parseTiff,
  tiffImageDescription,
} from '@niivue/niivue'
import {
  emissionColor,
  type PlateFiles,
  type PlateIndex,
  type PlatePlane,
  wellName,
} from './plate'
import { groupBy } from './stack'

/** Size and calibration are only in the TIFFs. */
async function describe(files: PlateFiles, file: string) {
  const tiff = parseTiff(await (await files.read(file)).arrayBuffer())
  const tag = (id: number) => tiff.ifds[0].tags.get(id)?.values[0] ?? 0
  const text = tiffImageDescription(tiff) ?? ''
  const about: Record<string, string> = {}
  for (const [, id, value] of text.matchAll(
    /<prop id="([^"]*)"[^>]*\bvalue="([^"]*)"/g,
  ))
    about[id] = decodeXmlEntities(value)
  return { size: [tag(256), tag(257)] as [number, number], about }
}

/**
 * Molecular Devices ImageXpress (MetaXpress): the `.HTD` file says which wells,
 * sites and wavelengths were recorded, the names of the TIFFs follow from it.
 */
export async function indexImageXpress(files: PlateFiles): Promise<PlateIndex> {
  if (!files.isListed)
    throw new Error('An ImageXpress index names no files: open its folder')
  const htd = new Map(
    [
      ...(await (await files.read(files.name)).text()).matchAll(
        /^"([^"]*)",[ \t]*(.*?)\s*$/gm,
      ),
    ].map(([, key, value]) => [
      key,
      value.split(/,\s*/).map((v) => v.replace(/^"|"$/g, '')),
    ]),
  )
  const count = (key: string) => Number(htd.get(key)?.[0] ?? 1)
  const isOn = (key: string) => htd.get(key)?.[0] === 'TRUE'
  /** The selected cells of a grid, row by row. */
  const selected = (key: string, rows: number) =>
    Array.from({ length: rows }, (_, row) =>
      (htd.get(`${key}${row + 1}`) ?? []).flatMap((on, column) =>
        on === 'TRUE' ? [{ row, column }] : [],
      ),
    ).flat()

  const name = files.name.replace(/\.htd$/i, '')
  const rows = count('YWells')
  const slices = isOn('ZSeries') ? count('ZSteps') : 1
  const unsupported = new Error(
    'This ImageXpress plate has a layout that is not supported',
  )
  if (!(rows <= 52 && count('YSites') <= 99 && count('NWavelengths') <= 64))
    throw unsupported
  const sites = isOn('Sites')
    ? selected('SiteSelection', count('YSites'))
    : [null]
  const waves = Array.from({ length: count('NWavelengths') }, (_, i) => i + 1)
  // As for sites: a plate of one wavelength may leave it out of the names.
  const isWaveNamed = htd.get('Waves')?.[0] !== 'FALSE' || waves.length > 1
  const wells = selected('WellsSelection', rows)
  const planes: PlatePlane[] = []
  const total =
    wells.length * sites.length * waves.length * slices * count('TimePoints')
  if (!(total < 1e6) || waves.some((w) => count(`WaveCollect${w}`) !== 1))
    throw unsupported
  for (const { row, column } of wells)
    for (const [s, site] of sites.entries())
      for (const channel of waves)
        for (let t = 1; t <= count('TimePoints'); t++)
          for (let z = 1; z <= slices; z++)
            planes.push({
              row,
              column,
              field: s + 1,
              channel,
              z,
              t,
              file:
                `TimePoint_${t}/${isOn('ZSeries') ? `ZStep_${z}/` : ''}` +
                `${name}_${wellName(row, column)}${site ? `_s${s + 1}` : ''}${isWaveNamed ? `_w${channel}` : ''}.TIF`,
              zUm: 0,
              position: site && [site.column, -site.row],
            })

  const channels: PlateIndex['channels'] = new Map()
  for (const channel of waves) {
    const own = planes.filter((p) => p.channel === channel && files.has(p.file))
    // Any one will do: without a file, nothing of the channel can be shown.
    // A damaged one is passed over; its field fails when read.
    let sample: Awaited<ReturnType<typeof describe>> | undefined
    for (const { file } of own) {
      sample = await describe(files, file).catch(() => undefined)
      if (sample) break
    }
    const about = sample?.about ?? {}
    const pixelUm: [number, number] = [
      Number(about['spatial-calibration-x']),
      Number(about['spatial-calibration-y']),
    ]
    const isCalibrated =
      about['spatial-calibration-state'] === 'on' &&
      about['spatial-calibration-units'] === 'um' &&
      pixelUm.every((um) => um > 0 && um < Infinity)
    channels.set(channel, {
      name: htd.get(`WaveName${channel}`)?.[0] || `Channel ${channel}`,
      color: emissionColor(Number(about.wavelength)),
      isBrightfield: false,
      size: sample?.size ?? [0, 0],
      pixelUm: isCalibrated ? pixelUm : null,
    })
    if (channel === 1) {
      // The stage height is stated per TIFF: two of one stack give the step.
      // Few reads for each stack, so one without heights leaves some for the
      // next, and few in all: a plate can lack them altogether.
      let reads = 32
      const firstHeight = async (stack: PlatePlane[]) => {
        let tries = 2
        for (const { file, z } of stack) {
          if (!reads || !tries) return
          const tiff = await describe(files, file).catch(() => undefined)
          if (!tiff) continue
          reads--
          tries--
          const um = Number.parseFloat(tiff.about['z-position'])
          if (Number.isFinite(um)) return { z, um }
        }
      }
      const stacks = groupBy(
        own,
        (p) => `${p.row} ${p.column} ${p.field} ${p.t}`,
      )
      for (const stack of stacks.values()) {
        if (stack.length < 2) continue
        const low = await firstHeight(stack)
        const high = low && (await firstHeight(stack.toReversed()))
        if (!high || low.um === high.um) continue
        const step = (high.um - low.um) / (high.z - low.z)
        for (const plane of planes) plane.zUm = plane.z * step
        break
      }
    }
  }
  return { name, rows, columns: count('XWells'), channels, planes }
}
