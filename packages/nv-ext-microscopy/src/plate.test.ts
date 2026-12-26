import { afterEach, expect, test } from 'bun:test'
import { openPlate } from './index'

/** A 2 x 1 16-bit TIFF, uncompressed, both pixels `value`. */
function tiff(value: number, description = ''): Uint8Array<ArrayBuffer> {
  const text = new TextEncoder().encode(`${description}\0`)
  const entries = [
    [256, 3, 1, 2],
    [257, 3, 1, 1],
    [258, 3, 1, 16],
    [259, 3, 1, 1],
    [262, 3, 1, 1],
    [270, 2, text.length, 134],
    [273, 4, 1, 130],
    [277, 3, 1, 1],
    [278, 3, 1, 1],
    [279, 4, 1, 4],
  ]
  const bytes = new Uint8Array(140 + text.length)
  const view = new DataView(bytes.buffer)
  view.setUint32(0, 0x002a4949, true)
  view.setUint32(4, 8, true)
  view.setUint16(8, entries.length, true)
  for (const [i, [tag, type, count, content]] of entries.entries()) {
    view.setUint16(10 + i * 12, tag, true)
    view.setUint16(12 + i * 12, type, true)
    view.setUint32(14 + i * 12, count, true)
    view.setUint32(18 + i * 12, content, true)
  }
  view.setUint16(130, value, true)
  view.setUint16(132, value, true)
  bytes.set(text, 134)
  return bytes
}

const folder = (contents: Record<string, string | Uint8Array<ArrayBuffer>>) =>
  Object.entries(contents).map(([path, content]) => {
    const file = new File([content], path.split('/').pop() ?? '')
    Object.defineProperty(file, 'webkitRelativePath', { value: `my/${path}` })
    return file
  })

const phenixImage = (field: number, z: number, state = 'Ok', step = 2e-6) =>
  `<Image Version="1"><id>x</id><State>${state}</State><URL>f${field}z${z}.tiff</URL>
  <Row>2</Row><Col>3</Col><FieldID>${field}</FieldID><PlaneID>${z}</PlaneID><TimepointID>0</TimepointID>
  <ChannelID>1</ChannelID><ChannelName>A &amp; B</ChannelName><ChannelType>Fluorescence</ChannelType>
  <ImageResolutionX Unit="m">5E-07</ImageResolutionX><ImageResolutionY Unit="m">5E-07</ImageResolutionY>
  <ImageSizeX>2</ImageSizeX><ImageSizeY>1</ImageSizeY><PositionX Unit="m">-0.001</PositionX>
  <PositionY Unit="m">0.002</PositionY><PositionZ Unit="m">${z * step}</PositionZ>
  <MainEmissionWavelength Unit="nm">522</MainEmissionWavelength></Image>`

test('Opera Phenix: a stack, and fields that lack a plane', async () => {
  const plate = await openPlate(
    folder({
      'Images/Index.idx.xml': `<EvaluationInputData><Plates><Plate><Name>P1</Name><PlateRows>16</PlateRows>
        <PlateColumns>24</PlateColumns><Well id="0203" /></Plate></Plates>
        <Wells><Well><Image id="x" /></Well></Wells><Images>
        ${[1, 2, 3].flatMap((f) => [2, 1, 3].map((z) => phenixImage(f, z, f === 3 && z === 3 ? 'Error' : 'Ok'))).join('')}
        ${phenixImage(4, 1)}${phenixImage(4, 3)}
        ${phenixImage(5, 1)}${phenixImage(5, 2).replace('<PlaneID>2<', '<PlaneID> <')}</Images></EvaluationInputData>`,
      'Images/._Index.idx.xml': 'left by macOS',
      'Images/Index.xml': '<EvaluationInputData xmlns="a/HarmonyV5">not read',
      ...Object.fromEntries(
        [1, 2, 3, 4, 5].flatMap((f) =>
          [1, 2, 3]
            .filter((z) => f !== 2 || z !== 3)
            .map((z) => [`Images/f${f}z${z}.tiff`, tiff(f * 10 + z)]),
        ),
      ),
    }),
  )
  expect(plate).toMatchObject({ name: 'P1', rows: 16, columns: 24 })
  expect(plate.wells.map((w) => [w.name, w.row, w.column])).toEqual([
    ['B03', 1, 2],
  ])
  const [whole, missing, failed, gap, blank] = plate.wells[0].fields
  expect(whole.status).toBe('available')
  expect(whole.position).toEqual([-1000, 2000])
  const [image] = whole.images
  expect(image.dims).toEqual([2, 1, 3])
  expect(image.spacingUm?.[2]).toBeCloseTo(2)
  expect(image.channels[0]).toMatchObject({ name: 'A & B', color: [0, 255, 0] })
  expect(Array.from((await image.read(0, [0]))[0])).toEqual([
    11, 11, 12, 12, 13, 13,
  ])
  // Never a shorter stack, nor a blank slice.
  for (const field of [missing, failed, gap, blank]) {
    expect(field.status).toBe('unavailable')
    expect(field.images).toEqual([])
  }
  expect(missing.problems).toEqual(['f2z3.tiff is missing'])
  expect(failed.problems).toEqual(['f3z3.tiff: recorded as "Error"'])
  expect(gap.problems).toEqual(['A & B: some slices are not recorded'])
})

test('Opera Phenix: Index.xml of Harmony 6 and 7 describes channels in Maps', async () => {
  const image = (channel: number) =>
    `<Image Version="1"><State>Ok</State><URL>r02c03/ch${channel}.tiff</URL><Row>2</Row><Col>3</Col>
    <FieldID>1</FieldID><PlaneID>1</PlaneID><TimepointID>1</TimepointID><ChannelID>${channel}</ChannelID></Image>`
  const entry = (channel: number, name: string, nm: number) =>
    `<Entry ChannelID="${channel}"><ChannelName>${name}</ChannelName>
    <ImageResolutionX Unit="m">5E-07</ImageResolutionX><ImageResolutionY Unit="m">5E-07</ImageResolutionY>
    <ImageSizeX>2</ImageSizeX><ImageSizeY>1</ImageSizeY>
    <MainEmissionWavelength Unit="nm">${nm}</MainEmissionWavelength></Entry>`
  const files = (namespace: string) =>
    folder({
      'other/Index.xml': '<catalog xmlns="x" />',
      'Images/Index.xml': `<EvaluationInputData Version="2" xmlns="${namespace}"><Name>P</Name>
        <PlateRows>8</PlateRows><PlateColumns>12</PlateColumns><Wells /><Maps>
        <Map><Entry ChannelID="1"><FlatfieldProfile /></Entry><Entry ChannelID="2" /></Map>
        <Map>${entry(2, 'DAPI', 456)}${entry(1, 'GFP', 522)}</Map></Maps>
        <Images>${image(1)}${image(2)}</Images></EvaluationInputData>`,
      'Images/r02c03/ch1.tiff': tiff(1),
      'Images/r02c03/ch2.tiff': tiff(2),
    })
  const plate = await openPlate(files('43B2/HarmonyV7'))
  const [opened] = plate.wells[0].fields[0].images
  expect(opened.channels).toMatchObject([
    { name: 'GFP', color: [0, 255, 0] },
    { name: 'DAPI', color: [0, 0, 255] },
  ])
  expect(opened.spacingUm?.[0]).toBeCloseTo(0.5)
  expect(Array.from((await opened.read(0, [1]))[0])).toEqual([2, 2])
  await expect(openPlate(files('x'))).rejects.toThrow('No plate here')
})

test('Opera Phenix: unequal steps are not joined, a cut index is refused', async () => {
  const channel2 = (xml: string) =>
    xml.replace('<ChannelID>1<', '<ChannelID>2<').replace(/<PositionX.*?X>/, '')
  const index = `<EvaluationInputData><Name>P</Name><PlateRows>8</PlateRows><PlateColumns>12</PlateColumns><Wells />
    ${[1, 2].map((z) => channel2(phenixImage(1, z, 'Ok', 1e-5)) + phenixImage(1, z)).join('')}`
  const files = (xml: string) =>
    folder({ 'Index.idx.xml': xml, 'f1z1.tiff': tiff(1), 'f1z2.tiff': tiff(2) })
  const plate = await openPlate(files(`${index}</EvaluationInputData>`))
  const [field] = plate.wells[0].fields
  expect(field.position).toBeNull()
  expect(field.images.map((i) => Math.round(i.spacingUm?.[2] ?? 0))).toEqual([
    10, 2,
  ])
  await expect(openPlate(files(index))).rejects.toThrow('cut short')
})

test('Opera Phenix: a well outside the plate is refused, not filed under another', async () => {
  const at = (row: number, col: number, field: number) =>
    phenixImage(field, 1)
      .replace('<Row>2<', `<Row>${row}<`)
      .replace('<Col>3<', `<Col>${col}<`)
  const index = `<EvaluationInputData><Name>P</Name><PlateRows>2</PlateRows><PlateColumns>2</PlateColumns>
    <Wells />${at(2, 1, 1)}${at(1, 3, 2)}</EvaluationInputData>`
  await expect(openPlate(folder({ 'Index.idx.xml': index }))).rejects.toThrow(
    'outside the plate',
  )
})

test('Opera Phenix: unclosed images do not stall the page', async () => {
  const unclosed = '<Image Version="1"><Row>1</Row>'.repeat(4000)
  const index = `<EvaluationInputData><PlateRows>8</PlateRows><PlateColumns>12</PlateColumns>
    ${unclosed}${'x'.repeat(2e6)}</EvaluationInputData>`
  const start = performance.now()
  await expect(openPlate(folder({ 'Index.idx.xml': index }))).rejects.toThrow(
    'lists no images',
  )
  // Scanning to the end once per unclosed tag took about 5 s.
  expect(performance.now() - start).toBeLessThan(1000)
})

test('Opera Phenix: a pixel without a height is refused', async () => {
  const index = `<EvaluationInputData><PlateRows>8</PlateRows><PlateColumns>12</PlateColumns>
    ${phenixImage(1, 1).replace(/<ImageResolutionY.*?Y>/, '')}</EvaluationInputData>`
  // Not a pixel 0 µm high: a flat affine.
  await expect(openPlate(folder({ 'Index.idx.xml': index }))).rejects.toThrow(
    'not supported',
  )
})

const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
})

test('Yokogawa by URL: an image per z layout, read when asked', async () => {
  const record = (ch: number, z: number, action: string) =>
    `<bts:MeasurementRecord bts:Type="IMG" bts:Column="1" bts:Row="1" bts:TimePoint="1" bts:FieldIndex="1"
      bts:ZIndex="${z}" bts:Action="${action}" bts:X="0" bts:Y="781" bts:Z="${z * 8}" bts:Ch="${ch}">c ${ch}#${z}.tif</bts:MeasurementRecord>`
  const channel = (ch: number, source: string) =>
    `<bts:MeasurementChannel bts:Ch="${ch}" bts:HorizontalPixelDimension="0.65" bts:VerticalPixelDimension="0.65"
      bts:HorizontalPixels="2" bts:VerticalPixels="1" bts:ShadingCorrectionSource="${source}" />`
  // Two times of two slices, one of which lacks its number.
  const later = [1, 2].map((z) => record(1, z, '2D')).join('')
  const unnumbered =
    later.replace('bts:ZIndex="2"', '') +
    later.replaceAll('TimePoint="1"', 'TimePoint="2"')
  const server: Record<string, string | Uint8Array<ArrayBuffer>> = {
    'MeasurementData.mlf': `<bts:MeasurementData>${record(1, 1, '2D')}${record(2, 1, '2D')}
      ${[1, 2, 3].map((z) => record(3, z, 'BF3D')).join('')}
      ${unnumbered.replaceAll('FieldIndex="1"', 'FieldIndex="2"')}
      ${later.replace('ZIndex="2"', 'ZIndex=""').replaceAll('FieldIndex="1"', 'FieldIndex="3"')}
      <bts:MeasurementRecord bts:Type="ERR" bts:Column="2" bts:Row="1" bts:TimePoint="1" bts:FieldIndex="1" bts:ZIndex="1">no focus</bts:MeasurementRecord></bts:MeasurementData>`,
    'MeasurementDetail.mrf': `\uFEFF<?xml version="1.0"?><bts:MeasurementDetail bts:ColumnCount="24" bts:RowCount="16">
      <bts:MeasurementSamplePlate bts:Name="P2" />${(channel(1, 'SC_BP445-45_20x.tif') + channel(2, '')).replaceAll('bts:VerticalPixelDimension="0.65"', '')}${channel(3, '')}</bts:MeasurementDetail>`,
    'c 1#1.tif': tiff(11),
    'c 3#1.tif': tiff(31),
    'c 3#2.tif': tiff(32),
    'c 3#3.tif': tiff(33),
  }
  const asked: string[] = []
  globalThis.fetch = (async (url: URL) => {
    const name = decodeURIComponent(url.pathname.slice('/plate/'.length))
    asked.push(name + url.search)
    return new Response(server[name] ?? 'no', {
      status: name in server ? 200 : 404,
    })
  }) as unknown as typeof fetch

  const plate = await openPlate('https://x.org/plate/MeasurementData.mlf?key=1')
  expect(asked.sort()).toEqual([
    'MeasurementData.mlf?key=1',
    'MeasurementDetail.mrf?key=1',
  ])
  expect(plate.wells[1].fields[0].problems).toEqual([
    'no focus: recorded as "ERR"',
  ])
  const [field, ...damaged] = plate.wells[0].fields
  expect(damaged.map((f) => [f.status, f.images])).toEqual([
    ['unavailable', []],
    ['unavailable', []],
  ])
  expect(field.status).toBe('unverified')
  expect(field.images.map((i) => [i.name, i.channels.length, i.dims])).toEqual([
    ['Fluorescence', 2, [2, 1, 1]],
    ['Brightfield', 1, [2, 1, 3]],
  ])
  const [fluorescence, brightfield] = field.images
  expect(fluorescence.channels[0]).toMatchObject({
    name: 'Channel 1 (445/45 nm)',
    color: [0, 0, 255],
  })
  expect(brightfield.spacingUm).toEqual([0.65, 0.65, 8])
  // Its channels state no pixel height: not a 0 µm one.
  expect(fluorescence.spacingUm).toBeNull()
  expect(Array.from((await brightfield.read(0, [0]))[0])).toEqual([
    31, 31, 32, 32, 33, 33,
  ])
  expect(asked).toContain('c 3#1.tif?key=1')

  await expect(fluorescence.read(0, [0, 1])).rejects.toThrow(
    'c 2#1.tif is missing',
  )
  expect(field.status).toBe('unavailable')
  expect(field.problems).toEqual(['c 2#1.tif is missing'])
  server['c 2#1.tif'] = tiff(21)
  await fluorescence.read(0, [0, 1])
  expect(field.status).toBe('available')
})

test('ImageXpress: names follow the selected wells and sites', async () => {
  const about = (z: number, height = `${100 + z * 4}`) =>
    tiff(
      z,
      `<prop id="spatial-calibration-state" type="string" value="on"/><prop id="spatial-calibration-x" type="float" value="0.5"/>
       <prop id="spatial-calibration-y" type="float" value="0.5"/><prop id="spatial-calibration-units" type="string" value="um"/>
       <prop id="z-position" type="float" value="${height}"/><prop id="wavelength" type="int" value="432"/>`,
    )
  const htd = (zSteps: number, sites: string) =>
    `"HTSInfoFile", Version 1.0\r\n"TimePoints", 1\r\n"ZSeries", ${zSteps > 1 ? 'TRUE' : 'FALSE'}\r\n"ZSteps", ${zSteps}\r\n"XWells", 4\r\n"YWells", 2\r
"WellsSelection1", FALSE, FALSE, FALSE, FALSE\r\n"WellsSelection2", FALSE, TRUE, FALSE, FALSE\r\n${sites}"NWavelengths", 1\r\n"WaveName1", "DAPI"\r\n"WaveCollect1", 1\r\n"EndFile"\r\n`
  const sites =
    '"Sites", TRUE\r\n"XSites", 3\r\n"YSites", 2\r\n"SiteSelection1", FALSE, FALSE, FALSE\r\n"SiteSelection2", FALSE, TRUE, TRUE\r\n'
  const stack = await openPlate(
    folder({
      'a.HTD': htd(2, sites),
      'TimePoint_1/ZStep_1/a.HTD': htd(2, sites),
      // A damaged file does not keep the plate shut, nor one without a height
      // set the scale.
      'TimePoint_1/ZStep_1/a_B02_s1_w1.TIF': new Uint8Array(0),
      'TimePoint_1/ZStep_2/a_B02_s1_w1.TIF': about(2, ''),
      'TimePoint_1/ZStep_1/a_B02_s2_w1.TIF': about(1),
      'TimePoint_1/ZStep_2/a_B02_s2_w1.TIF': about(2),
    }),
  )
  expect(stack.wells.map((w) => w.name)).toEqual(['B02'])
  const [first, second] = stack.wells[0].fields
  expect(first.position).toEqual([1, -1])
  await expect(first.images[0].read(0, [0])).rejects.toThrow('too small')
  expect([second.position, second.status]).toEqual([[2, -1], 'available'])
  expect(second.images[0].dims).toEqual([2, 1, 2])
  expect(second.images[0].spacingUm).toEqual([0.5, 0.5, 4])
  expect(second.images[0].channels[0].name).toBe('DAPI')

  // A long stack without heights: the step comes from the next one, or none.
  const stacksOf = (sitesWithFiles: number[]) =>
    Object.fromEntries(
      sitesWithFiles.flatMap((site) =>
        Array.from({ length: 41 }, (_, i) => [
          `TimePoint_1/ZStep_${i + 1}/a_B02_s${site}_w1.TIF`,
          about(i + 1, site === 1 ? '' : undefined),
        ]),
      ),
    )
  const spacings = async (withFiles: number[]) =>
    (
      await openPlate(
        folder({ 'a.HTD': htd(41, sites), ...stacksOf(withFiles) }),
      )
    ).wells[0].fields.map((f) => f.images.map((i) => i.spacingUm))
  expect(await spacings([1, 2])).toEqual([[[0.5, 0.5, 4]], [[0.5, 0.5, 4]]])
  expect(await spacings([1])).toEqual([[null], []])

  // One slice and one site: no folder and no number for them.
  const single = await openPlate(
    folder({
      'a.HTD': htd(1, '"Sites", FALSE\r\n'),
      'TimePoint_1/a_B02_w1.tif': about(1),
    }),
  )
  expect(single.wells[0].fields.map((f) => [f.status, f.position])).toEqual([
    ['available', null],
  ])

  await expect(
    openPlate(
      folder({
        'a.HTD': htd(1e5, sites).replace(
          '"NWavelengths", 1',
          '"NWavelengths", 6',
        ),
      }),
    ),
  ).rejects.toThrow('not supported')
})
