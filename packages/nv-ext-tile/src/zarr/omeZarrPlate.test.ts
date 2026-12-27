import { expect, test } from 'bun:test'
import { json } from './n5Store'
import { openOmeZarrPlate } from './omeZarrPlate'

const AXES = [
  { name: 't', type: 'time' },
  { name: 'c', type: 'channel' },
  { name: 'z', type: 'space', unit: 'micrometer' },
  { name: 'y', type: 'space', unit: 'micrometer' },
  { name: 'x', type: 'space', unit: 'micrometer' },
]
const [T, C, Z, Y, X] = [2, 2, 2, 2, 3]
/** Says which plane it is of: `code` of the image, then t, c, z, y, x digits. */
const voxel = (code: number, t: number, c: number, z: number, i: number) =>
  code * 1000 + t * 400 + c * 200 + z * 100 + i

/** A 2 x 2 plate as folder files; `reads` collects the paths opened. */
function plateFiles(
  version: 2 | 3,
  wells: Record<string, string[]>,
  plate = {},
) {
  const reads: string[] = []
  const files: File[] = []
  const add = (path: string, bytes: Uint8Array) => {
    const file = new File([bytes as BlobPart], path.split('/').pop() ?? '')
    files.push(
      Object.defineProperties(file, {
        webkitRelativePath: { value: `p.zarr/${path}` },
        arrayBuffer: {
          value: () => {
            reads.push(path)
            return new Response(bytes as BodyInit).arrayBuffer()
          },
        },
      }),
    )
  }
  const group = (path: string, attrs: object) => {
    if (version === 3)
      return add(
        `${path}zarr.json`,
        json({
          zarr_format: 3,
          node_type: 'group',
          attributes: { ome: { version: '0.5', ...attrs } },
        }),
      )
    add(`${path}.zgroup`, json({ zarr_format: 2 }))
    add(`${path}.zattrs`, json(attrs))
  }
  const image = (path: string, code: number) => {
    const scale = [1, 1, 2, 0.5, 0.25]
    const coordinateTransformations = [{ type: 'scale', scale }]
    group(path, {
      multiscales: [
        { axes: AXES, datasets: [{ path: '0', coordinateTransformations }] },
      ],
    })
    const shape = [T, C, Z, Y, X]
    const chunk = [1, 1, 1, Y, X]
    add(
      `${path}0/${version === 3 ? 'zarr.json' : '.zarray'}`,
      json(
        version === 3
          ? {
              zarr_format: 3,
              node_type: 'array',
              shape,
              data_type: 'uint16',
              chunk_grid: {
                name: 'regular',
                configuration: { chunk_shape: chunk },
              },
              chunk_key_encoding: { name: 'default' },
              fill_value: 0,
              codecs: [{ name: 'bytes', configuration: { endian: 'little' } }],
              attributes: {},
            }
          : {
              zarr_format: 2,
              shape,
              chunks: chunk,
              dtype: '<u2',
              compressor: null,
              fill_value: 0,
              order: 'C',
              filters: null,
              dimension_separator: '/',
            },
      ),
    )
    for (let t = 0; t < T; t++)
      for (let c = 0; c < C; c++)
        for (let z = 0; z < Z; z++)
          add(
            `${path}0/${version === 3 ? 'c/' : ''}${t}/${c}/${z}/0/0`,
            new Uint8Array(
              Uint16Array.from({ length: Y * X }, (_, i) =>
                voxel(code, t, c, z, i),
              ).buffer,
            ),
          )
  }
  group('', {
    plate: {
      rows: [{ name: 'A' }, { name: 'B' }],
      columns: [{ name: '1' }, { name: '2' }],
      wells: Object.keys(wells).map((path) => ({ path })),
      ...plate,
    },
  })
  for (const [w, [path, fields]] of Object.entries(wells).entries()) {
    group(`${path}/`, { well: { images: fields.map((f) => ({ path: f })) } })
    for (const f of new Set(fields)) {
      image(`${path}/${f}/`, 1 + w * 2 + Number(f))
      image(`${path}/${f}/labels/nuclei/`, 60)
    }
  }
  return { files, reads }
}

const isPixels = (path: string) => /\/\d\/\d\/\d\/0\/0$/.test(path)

test.each([
  2, 3,
] as const)('a Zarr v%i plate reads each plane from its own well and field', async (version) => {
  const { files, reads } = plateFiles(version, {
    'A/1': ['0', '1'],
    'B/2': ['0', '1'],
  })
  const plate = await openOmeZarrPlate(files)
  expect(plate.wells.map((w) => [w.name, w.row, w.column])).toEqual([
    ['A01', 0, 0],
    ['B02', 1, 1],
  ])
  // The map costs the plate's and wells' metadata, not each image's.
  expect(reads.filter((p) => p.split('/').length > 3)).toEqual([])
  expect(plate.problems).toEqual([])
  for (const [w, well] of plate.wells.entries())
    for (const [f, field] of well.fields.entries()) {
      expect(field.status).toBe('unverified')
      await field.open()
      expect(field.status).toBe('available')
      const [image] = field.images
      expect(image).toMatchObject({
        dims: [X, Y, Z],
        spacingUm: [0.25, 0.5, 2],
        timepoints: T,
      })
      expect(reads.some(isPixels)).toBe(false)
      for (let t = 0; t < T; t++) {
        const got = await image.read(t, [1, 0])
        for (const [order, c] of [1, 0].entries())
          expect([...got[order]]).toEqual(
            Array.from({ length: Z * Y * X }, (_, i) =>
              voxel(1 + w * 2 + f, t, c, Math.floor(i / (X * Y)), i % (X * Y)),
            ),
          )
      }
      reads.length = 0
    }
})

test('contradictions are reported and no field is invented', async () => {
  const { files } = plateFiles(
    2,
    { 'A/1': ['0'] },
    {
      rows: [{ name: 'C' }, { name: 'A' }],
      wells: [{ path: 'A/1' }, { path: 'A/1' }, { path: 'C/2' }],
      field_count: 2,
    },
  )
  const plate = await openOmeZarrPlate(files)
  expect(plate.wells).toMatchObject([
    { name: 'A01', row: 1, fields: [{ name: '0' }] },
  ])
  expect(plate.problems).toEqual([
    'Well A/1 is listed twice',
    'Well C/2 is missing',
    'The plate states 2 fields a well; its wells list 1 at most',
  ])
})

test.each([
  ['A/1/1', 'A/1/1/zarr.json is missing'],
  ['A/1/1/0', 'A/1/1/0/zarr.json is missing'],
])('a field without %s is unavailable', async (gone, problem) => {
  const { files } = plateFiles(3, { 'A/1': ['0', '1'] })
  const broken = files.filter(
    (f) => !f.webkitRelativePath.startsWith(`p.zarr/${gone}/`),
  )
  const [, field] = (await openOmeZarrPlate(broken)).wells[0].fields
  await field.open()
  expect(field.status).toBe('unavailable')
  expect(field.problems).toEqual([problem])
  expect(field.images).toEqual([])
})

test('a well that cannot be read stops the others', async () => {
  const names = Array.from({ length: 99 }, (_, i) => `${i + 1}`)
  const { files, reads } = plateFiles(
    3,
    Object.fromEntries(names.map((name) => [`A/${name}`, ['0']])),
    { columns: names.map((name) => ({ name })) },
  )
  // The later of two files at one path is the one read.
  const damaged = Object.defineProperty(
    new File(['?'], 'zarr.json'),
    'webkitRelativePath',
    { value: 'p.zarr/A/1/zarr.json' },
  )
  await expect(openOmeZarrPlate([...files, damaged])).rejects.toThrow('JSON')
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(reads.length).toBeLessThan(names.length)
})

/** `files` with the file at `path` replaced by `value` as JSON. */
const withJson = (files: File[], path: string, value: unknown) => [
  ...files,
  Object.defineProperty(
    new File([JSON.stringify(value)], 'zarr.json'),
    'webkitRelativePath',
    { value: `p.zarr/${path}` },
  ),
]
const ome = (attrs: object) => ({ attributes: { ome: attrs } })

test('a malformed well or an image outside the plate is a problem', async () => {
  const paths = [{ path: 'A/1' }, {}, null, { path: 'A/2' }, { path: 'B/1' }]
  const { files } = plateFiles(
    3,
    { 'A/1': ['0'], 'A/2': ['0'], 'B/1': ['0'] },
    { wells: paths },
  )
  const noImages = withJson(files, 'A/1/zarr.json', ome({ well: {} }))
  const images = [
    null,
    { path: '../../../x' },
    { path: '%2E./x' },
    { path: '0' },
  ]
  const plate = await openOmeZarrPlate(
    withJson(noImages, 'A/2/zarr.json', ome({ well: { images } })),
  )
  expect(plate.wells.map((w) => [w.name, w.fields.length])).toEqual([
    ['A02', 1],
    ['B01', 1],
  ])
  expect(plate.problems.sort()).toEqual([
    ...Array(2).fill('The plate lists a well without a usable path'),
    'Well A/1 lists no images',
    ...Array(3).fill('Well A/2 lists an image without a usable path'),
  ])
})

test('a folder of several stores is refused', async () => {
  const { files } = plateFiles(3, { 'A/1': ['0'] })
  const other = Object.defineProperty(
    new File(['{}'], 'zarr.json'),
    'webkitRelativePath',
    { value: 'other.zarr/zarr.json' },
  )
  await expect(openOmeZarrPlate([...files, other])).rejects.toThrow('More than')
})

test('a field with an unusable scale states no spacing', async () => {
  const { files } = plateFiles(3, { 'A/1': ['0'] })
  for (const [x, spacing] of [
    [0.25, [0.25, 0.5, 2]],
    [0, null],
  ] as const) {
    const scale = [1, 1, 2, 0.5, x]
    const coordinateTransformations = [{ type: 'scale', scale }]
    const datasets = [{ path: '0', coordinateTransformations }]
    const multiscales = [{ axes: AXES, datasets }]
    const plate = await openOmeZarrPlate(
      withJson(files, 'A/1/0/zarr.json', {
        zarr_format: 3,
        node_type: 'group',
        ...ome({ version: '0.5', multiscales }),
      }),
    )
    const [field] = plate.wells[0].fields
    await field.open()
    expect(field.images[0].spacingUm).toEqual(
      spacing as [number, number, number] | null,
    )
  }
})

test('an abort while the wells are read stops the opening', async () => {
  const names = Array.from({ length: 99 }, (_, i) => `${i + 1}`)
  const { files, reads } = plateFiles(
    3,
    Object.fromEntries(names.map((name) => [`A/${name}`, ['0']])),
    { columns: names.map((name) => ({ name })) },
  )
  const abort = new AbortController()
  const opened = openOmeZarrPlate(files, { signal: abort.signal })
  for (let i = 0; i < 1000 && reads.length < 2; i++) await Promise.resolve()
  abort.abort()
  await expect(opened).rejects.toThrow('abort')
  expect(reads.length).toBeLessThan(names.length)
})
