/** Builds small CZI files for tests, here and in nv-ext-tile. */
export const RAW = 0
export const JPEG_XR = 4
export const ZSTD_HEADER = 6
export const GRAY16 = 1
export const BGR24 = 3

export interface Block {
  at: Record<string, number>
  pixels: number[] | Uint8Array
  compression?: number
  isPyramid?: boolean
  /** Pixels of the slide it covers; default 2 x 2. */
  size?: [number, number]
  /** Pixels it holds, when fewer. */
  stored?: [number, number]
  pixelType?: number
}

/** A file of `blocks`, whose mosaic has `sizeM` tiles; numbers are 16-bit samples. */
export function czi(blocks: Block[], sizeM?: number) {
  const parts: Buffer[] = []
  let at = 0
  const segment = (id: string, data: Buffer) => {
    const header = Buffer.alloc(32)
    header.write(id)
    header.writeBigInt64LE(BigInt(data.length), 16)
    header.writeBigInt64LE(BigInt(data.length), 24)
    parts.push(header, data)
    at += 32 + data.length
    return at - 32 - data.length
  }
  const head = Buffer.alloc(80)
  segment('ZISRAWFILE', head)
  const entries = blocks.map((block) => {
    const { compression = RAW, size = [2, 2], stored = size } = block
    const { pixels } = block
    const raw =
      pixels instanceof Uint8Array
        ? Buffer.from(pixels)
        : Buffer.from(new Uint16Array(pixels).buffer)
    const split = Buffer.from([
      ...raw.filter((_, i) => i % 2 === 0),
      ...raw.filter((_, i) => i % 2 === 1),
    ])
    const data =
      compression === ZSTD_HEADER
        ? Buffer.concat([Buffer.from([3, 1, 1]), Bun.zstdCompressSync(split)])
        : raw
    const dims = Object.entries({ X: 0, Y: 0, ...block.at })
    const entry = Buffer.alloc(32 + 20 * dims.length)
    entry.write('DV')
    entry.writeInt32LE(block.pixelType ?? GRAY16, 2)
    entry.writeBigInt64LE(BigInt(at), 6)
    entry.writeInt32LE(compression, 18)
    entry.writeUInt8(Number(block.isPyramid ?? false), 22)
    entry.writeInt32LE(dims.length, 28)
    for (const [i, [name, start]] of dims.entries()) {
      const from = 32 + 20 * i
      const axis = 'XY'.indexOf(name)
      entry.write(name, from)
      entry.writeInt32LE(start, from + 4)
      entry.writeInt32LE(size[axis] ?? 1, from + 8)
      entry.writeInt32LE(stored[axis] ?? 0, from + 16)
    }
    const sizes = Buffer.alloc(16)
    const note = Buffer.from('<METADATA/>')
    sizes.writeInt32LE(note.length, 0)
    sizes.writeBigInt64LE(BigInt(data.length), 8)
    const padded = Buffer.alloc(Math.max(240, entry.length))
    entry.copy(padded)
    segment('ZISRAWSUBBLOCK', Buffer.concat([sizes, padded, note, data]))
    return entry
  })
  const count = Buffer.alloc(128)
  count.writeInt32LE(entries.length)
  head.writeBigInt64LE(
    BigInt(segment('ZISRAWDIRECTORY', Buffer.concat([count, ...entries]))),
    52,
  )
  const xml =
    Buffer.from(`<?xml version="1.0"?><ImageDocument><Metadata><Information><Image>${sizeM ? `<SizeM>${sizeM}</SizeM>` : ''}<Dimensions>
    <Channels><Channel Id="a" Name="Ch1"/><Channel Id="b" Name="Ch2"><Color>#FF00FF33</Color></Channel></Channels>
    <S><Scenes><Scene Index="0" Name="A1"/><Scene Index="1" Name="B&amp;2"/></Scenes></S>
    </Dimensions></Image></Information>
    <Scaling><Items><Distance Id="X"><Value>1E-07</Value></Distance><Distance Id="Y"><Value>2E-07</Value></Distance></Items></Scaling>
    <DisplaySetting><Channels><Channel Id="b" Name="GFP"/><Channel Id="a" Name="DAPI"><Color>#0000FF</Color></Channel></Channels></DisplaySetting>
    </Metadata></ImageDocument>`)
  const length = Buffer.alloc(256)
  length.writeInt32LE(xml.length)
  head.writeBigInt64LE(
    BigInt(segment('ZISRAWMETADATA', Buffer.concat([length, xml]))),
    60,
  )
  return new Uint8Array(Buffer.concat(parts))
}
