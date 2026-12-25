import { expect, test } from 'bun:test'
import { openMicroscopy } from './index'

const GREEN = 'bbbbbbbb-0000-0000-0000-000000000001'
const RED = 'aaaaaaaa-0000-0000-0000-000000000002'

/** One row of two 16-bit pixels per plane, a pixel per block. */
function oir(
  planes: [name: string, pixels: number[]][],
  slices: number,
  times = 0,
  waves = 0,
): Blob {
  const parts: Buffer[] = [Buffer.alloc(96)]
  const offsets: number[] = []
  let at = 96
  const block = (type: number, data: Buffer) => {
    const head = Buffer.alloc(8)
    head.writeUInt32LE(data.length, 0)
    head.writeUInt32LE(type, 4)
    parts.push(head, data)
    offsets.push(at)
    at += 8 + data.length
  }
  const described = (id: string, order: number, name: string) =>
    `<c:channel id="${id}" order="${order}"><c:name>${name}</c:name><c:length><p:x>0.5</p:x><p:y>0.25</p:y><p:z>2</p:z></c:length></c:channel>`
  block(
    1,
    Buffer.from(
      '....<?xml version="1.0"?><lsmframe:frameProperties><b:width>2</b:width><b:height>1</b:height><b:depth>2</b:depth></lsmframe:frameProperties>',
    ),
  )
  block(
    0,
    Buffer.from(
      `<?xml version="1.0"?><lut:LUT><lut:name>Red</lut:name></lut:LUT>..<?xml version="1.0"?><lsmimage:imageProperties>
      ${described(RED, 2, 'CH2')}${described('cccccccc', 0, 'unused')}${described(GREEN, 1, 'CH1')}
      <p:axis enable="true" paramEnable="true"><p:axis>ZSTACK</p:axis><p:maxSize>${slices}</p:maxSize></p:axis>
      <p:axis enable="true" paramEnable="false"><p:axis>ZSTACK</p:axis><p:maxSize>21</p:maxSize></p:axis>
      <p:axis enable="${times > 0}"><p:axis>TIMELAPSE</p:axis><p:maxSize>${times || 10}</p:maxSize></p:axis>
      <p:axis enable="${waves > 0}"><p:axis>LAMBDA</p:axis><p:startPosition>420.0</p:startPosition><p:step>50.0</p:step><p:maxSize>${waves}</p:maxSize></p:axis>
      </lsmimage:imageProperties>`,
    ),
  )
  for (const [name, pixels] of planes)
    for (const [i, pixel] of pixels.entries()) {
      const label = Buffer.from(`${name}_${i}`)
      const sizes = Buffer.alloc(12)
      sizes.writeUInt32LE(label.length, 8)
      block(3, Buffer.concat([sizes, label]))
      block(4, Buffer.from(Uint16Array.of(pixel).buffer))
    }
  const index = Buffer.alloc(4 + 8 * offsets.length, 0xff)
  for (const [i, offset] of offsets.entries())
    index.writeBigUInt64LE(BigInt(offset), 4 + 8 * i)
  parts.push(index)
  parts[0].write('OLYMPUSRAWFORMAT')
  parts[0].writeBigUInt64LE(BigInt(at + index.length), 32)
  parts[0].writeBigUInt64LE(BigInt(at), 40)
  return new Blob([new Uint8Array(Buffer.concat(parts))])
}

test('planes are put together from their blocks', async () => {
  const [image] = await openMicroscopy(
    oir(
      [
        [`REF_LSM0_${GREEN}`, [9, 9]],
        [`z001_0_1_${RED}`, [5, 6]],
        [`z002_0_1_${GREEN}`, [3, 4]],
        [`z001_0_1_${GREEN}`, [1, 2]],
        [`z002_0_1_${RED}`, [7, 8]],
      ],
      2,
    ),
  )
  expect(image.dims).toEqual([2, 1, 2])
  expect(image.spacingUm).toEqual([0.5, 0.25, 2])
  expect(image.channels.map((c) => c.name)).toEqual(['CH1', 'CH2'])
  expect((await image.read(0, [0, 1])).map((v) => [...v])).toEqual([
    [1, 2, 3, 4],
    [5, 6, 7, 8],
  ])
})

test('each wavelength of a lambda scan is a channel', async () => {
  const planes: [string, number[]][] = [
    [`l001_0_1_${RED}`, [3, 4]],
    [`l001_0_1_${GREEN}`, [1, 2]],
    [`l002_0_1_${GREEN}`, [5, 6]],
    [`l002_0_1_${RED}`, [7, 8]],
  ]
  const [scan] = await openMicroscopy(oir(planes, 1, 0, 2))
  expect(scan.channels.map((c) => c.name)).toEqual([
    'CH1 420 nm',
    'CH2 420 nm',
    'CH1 470 nm',
    'CH2 470 nm',
  ])
  expect((await scan.read(0, [0, 1, 2, 3])).map((v) => [...v])).toEqual([
    [1, 2],
    [3, 4],
    [5, 6],
    [7, 8],
  ])
  await expect(
    openMicroscopy(oir(planes.slice(0, 3), 1, 0, 2)),
  ).rejects.toThrow('3 of 4 planes')
})

test('a line scan has a row per time point, more than its frame height', async () => {
  const lines = (pixels: number[]) =>
    openMicroscopy(oir([[`t001_0_1_${GREEN}`, pixels]], 1, 3))
  const [scan] = await lines([1, 2, 3, 4, 5, 6])
  expect([scan.dims, scan.timepoints]).toEqual([[2, 3, 1], 1])
  expect([...(await scan.read(0, [0]))[0]]).toEqual([1, 2, 3, 4, 5, 6])
  await expect(lines([1, 2, 3, 4])).rejects.toThrow('1 of 3 planes')
})

test('a recording goes on in the files beside it, or is refused', async () => {
  const part = (name: string, z: number) =>
    new File([oir([[`z00${z}_0_1_${GREEN}`, [z, 9]]], 3)], name)
  const [main, second, third] = [
    part('a.oir', 1),
    part('a_00001', 2),
    part('a_00002', 3),
  ]
  const other = part('ba_00001', 2)
  const [image] = await openMicroscopy(main, [third, other, second, main])
  expect([...(await image.read(0, [0]))[0]]).toEqual([1, 9, 2, 9, 3, 9])
  await expect(openMicroscopy(main)).rejects.toThrow('1 of 3 planes')
  await expect(openMicroscopy(main, [main, third, other])).rejects.toThrow(
    '1 of 3 planes',
  )
})
