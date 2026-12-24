/**
 * Leica LIF and LOF: raw samples whose XML gives the byte step of every axis
 * and channel. Layout from Python `liffile` (BSD-3).
 */
import {
  getTypedArrayConstructor,
  NiiDataType,
  type TypedVoxelArray,
} from '@niivue/niivue'
import { openEach, readBytes } from './stack'
import type { MicroscopyImage } from './volumes'
import { nodesAt, nodesNamed, parseXml, textAt, type XmlNode } from './xml'

const utf16 = new TextDecoder('utf-16le')
const damaged = () => new Error('LIF: the file is damaged')

/** Reads forward: Leica marks each part with 0x70 and each field with 0x2a. */
class Cursor {
  constructor(
    private file: Blob,
    public at = 0,
  ) {}

  /** `length` bytes, whose markers are at `marks`. */
  async read(length: number, ...marks: number[]) {
    const view = new DataView(await readBytes(this.file, this.at, length))
    if (marks.some((at) => view.getUint8(at) !== 0x2a)) throw damaged()
    this.at += length
    return view
  }

  async text(characters: number) {
    return utf16.decode(await this.read(characters * 2))
  }

  /** A part holding only text. */
  async document() {
    const view = await this.read(13, 8)
    if (view.getUint32(0, true) !== 0x70) throw damaged()
    return this.text(view.getUint32(9, true))
  }
}

interface Block {
  at: number
  size: number
}

async function readBlocks(file: Blob, cursor: Cursor, version: number) {
  const isWide = version === 2
  const blocks = new Map<string, Block>()
  while (cursor.at < file.size) {
    try {
      const view = isWide
        ? await cursor.read(22, 8, 17)
        : await cursor.read(18, 8, 13)
      const size = isWide
        ? Number(view.getBigUint64(9, true))
        : view.getUint32(9, true)
      const id = await cursor.text(view.getUint32(isWide ? 18 : 14, true))
      blocks.set(id, { at: cursor.at, size })
      cursor.at += size
    } catch {
      // The rest is cut off or is no block: images without theirs are refused.
      break
    }
  }
  return blocks
}

const X = 1
const Y = 2
const Z = 3
const TIME = 4
const EMISSION = 5
const EXCITATION = 9
const TILE = 10

const COLORS: Record<string, [number, number, number]> = {
  Gray: [255, 255, 255],
  Red: [255, 0, 0],
  Green: [0, 255, 0],
  Blue: [0, 0, 255],
  Cyan: [0, 255, 255],
  Magenta: [255, 0, 255],
  Yellow: [255, 255, 0],
}

function datatypeOf(channel: XmlNode) {
  const bits = Number(channel.attributes.Resolution)
  if (channel.attributes.DataType === '1') {
    if (bits === 32) return { code: NiiDataType.DT_FLOAT32, bytes: 4 }
  } else if (bits <= 8) return { code: NiiDataType.DT_UINT8, bytes: 1 }
  else if (bits <= 16) return { code: NiiDataType.DT_UINT16, bytes: 2 }
  else if (bits <= 32) return { code: NiiDataType.DT_UINT32, bytes: 4 }
  throw new Error(`LIF: ${bits}-bit samples are not supported`)
}

/** One image, or one per tile of a tile scan. */
function openImage(
  file: Blob,
  image: XmlNode,
  block: Block | undefined,
  name: string,
): MicroscopyImage[] {
  const about = nodesAt(image, 'ImageDescription')[0]
  const dimensions = nodesAt(about, 'Dimensions', 'DimensionDescription').map(
    ({ attributes: a }) => {
      const count = Number(a.NumberOfElements)
      return {
        id: Number(a.DimID),
        count,
        inc: Number(a.BytesInc),
        origin: Number(a.Origin),
        step: count > 1 ? Number(a.Length) / (count - 1) : 0,
        unit: a.Unit,
      }
    },
  )
  const absent = { count: 1, inc: 0, origin: 0, step: 0, unit: '' }
  const axis = (id: number) =>
    dimensions.find((d) => d.id === id && d.count > 1) ??
    dimensions.find((d) => d.id === id) ??
    absent
  const known = [X, Y, Z, TIME, EMISSION, EXCITATION, TILE]
  const other = dimensions.find(
    (d, i) =>
      !(d.count >= 1) ||
      (d.count > 1 &&
        (d.inc <= 0 ||
          !known.includes(d.id) ||
          dimensions.findIndex((e) => e.id === d.id && e.count > 1) !== i)),
  )
  if (other) throw new Error(`LIF: ${name}: axis ${other.id} is not supported`)
  const [x, y, z, time] = [axis(X), axis(Y), axis(Z), axis(TIME)]
  const [emission, excitation, tile] = [
    axis(EMISSION),
    axis(EXCITATION),
    axis(TILE),
  ]

  const described = nodesAt(about, 'Channels', 'ChannelDescription').map(
    (node) => ({
      node,
      ...datatypeOf(node),
      inc: Number(node.attributes.BytesInc),
    }),
  )
  described.sort((a, b) => a.inc - b.inc)
  // Older files name the dyes with the detector settings only.
  const settings = nodesAt(image, 'Attachment')
    .filter((n) => n.attributes.Name === 'HardwareSetting')
    .flatMap((n) => nodesAt(n, 'ATLConfocalSettingDefinition'))[0]
  const bands = nodesNamed(settings, 'MultiBand')
    .map((n) => n.attributes.DyeName)
    .filter(Boolean)
  const dyes = bands.length === described.length ? bands : []
  if (!described.length || !dimensions.some((d) => d.id === X))
    throw new Error(`LIF: ${name} is not an image`)
  const [{ bytes }] = described
  if (described.some((c) => c.bytes !== bytes))
    throw new Error(`LIF: ${name}: channels differ in sample size`)
  if ([...dimensions, ...described].some((d) => d.inc % bytes))
    throw new Error(`LIF: ${name}: samples are not aligned`)

  const extent =
    dimensions.reduce((sum, d) => sum + (d.count - 1) * d.inc, bytes) +
    Math.max(...described.map((c) => c.inc))
  const available = block ? Math.min(block.size, file.size - block.at) : 0
  if (!block || available < extent)
    throw new Error(`LIF: the pixels of ${name} are missing`)
  // Steps that overlap would make a small block a huge stack.
  const samples = dimensions.reduce((n, d) => n * d.count, described.length)
  if (available < samples * bytes)
    throw new Error(`LIF: ${name} states more samples than it holds`)

  // A camera interleaves red, green and blue, tagged 1 to 3, in either order.
  const tags = described.map((c) => c.node.attributes.ChannelTag).join('')
  const isColor =
    (tags === '321' || tags === '123') &&
    described.every((c, i) => c.inc === described[0].inc + i * bytes)
  if (isColor && bytes > 1)
    throw new Error(`LIF: ${name}: 16-bit color is not supported`)
  const [red, blue] = tags === '321' ? [2, 0] : [0, 2]
  const components = isColor ? 3 : 1

  // Each wavelength of a lambda scan is a channel.
  const channels = Array.from({ length: excitation.count }, (_, ex) =>
    Array.from({ length: emission.count }, (_, em) =>
      (isColor ? described.slice(0, 1) : described).map((channel, c) => {
        const { node, code } = channel
        const dye = nodesAt(node, 'ChannelProperty').find(
          (p) => textAt(p, 'Key') === 'DyeName',
        )
        const waves = [
          { axis: excitation, i: ex },
          { axis: emission, i: em },
        ].filter((w) => w.axis.count > 1)
        const title =
          (textAt(dye, 'Value') || (dyes[c] ?? '')).replace(/^Leica\//, '') ||
          (waves.length && described.length === 1 ? '' : `Channel ${c + 1}`)
        return {
          name: [
            title,
            ...waves.map(
              (w) =>
                `${Math.round((w.axis.origin + w.i * w.axis.step) * 1e9)} nm`,
            ),
          ]
            .filter(Boolean)
            .join(' '),
          color: isColor ? null : (COLORS[node.attributes.LUTName] ?? null),
          datatypeCode: isColor ? NiiDataType.DT_RGB24 : code,
          inc: channel.inc + ex * excitation.inc + em * emission.inc,
        }
      }),
    ),
  ).flat(2)

  const micrometers = (d: typeof absent) =>
    d.unit === 'm' ? Math.abs(d.step) * 1e6 : 0
  const sx = micrometers(x)
  const sy = micrometers(y) || sx

  // The slower axis in the file outside: an XZY scan stores Y slowest.
  const rows = { count: y.count, inc: y.inc, to: x.count }
  const slices = { count: z.count, inc: z.inc, to: x.count * y.count }
  const [outer, inner] =
    z.count < 2 || z.inc >= y.inc ? [slices, rows] : [rows, slices]
  const rowBytes = (x.count - 1) * x.inc + components * bytes
  const step = x.inc / bytes
  // Rows far apart, with time between them say, are read one by one.
  const isSparse = inner.inc > 8 * rowBytes
  const reads = isSparse ? inner.count : 1
  const readSize = isSparse
    ? rowBytes
    : (inner.count - 1) * inner.inc + rowBytes

  return Array.from({ length: tile.count }, (_, m) => ({
    name: tile.count > 1 ? `${name}, tile ${m + 1}` : name,
    dims: [x.count, y.count, z.count],
    spacingUm: sx ? [sx, sy, micrometers(z) || sx] : null,
    timepoints: time.count,
    channels: channels.map(({ inc: _, ...channel }) => channel),
    async read(t, wanted, signal) {
      const out: TypedVoxelArray[] = []
      for (const { datatypeCode, inc } of wanted.map((c) => channels[c])) {
        const make = getTypedArrayConstructor(datatypeCode) ?? Uint8Array
        const voxels = new make(x.count * y.count * z.count * components)
        const from = block.at + m * tile.inc + t * time.inc + inc
        for (let o = 0; o < outer.count; o++) {
          signal?.throwIfAborted()
          const at = from + o * outer.inc
          const chunks = await Promise.all(
            Array.from(
              { length: reads },
              async (_, i) =>
                new make(await readBytes(file, at + i * inner.inc, readSize)),
            ),
          )
          for (let i = 0; i < inner.count; i++) {
            const held = isSparse ? chunks[i] : chunks[0]
            const row = isSparse ? 0 : (i * inner.inc) / bytes
            const to = o * outer.to + i * inner.to
            if (isColor)
              for (
                let v = 0, s = row, d = to * 3;
                v < x.count;
                v++, s += step
              ) {
                voxels[d++] = held[s + red]
                voxels[d++] = held[s + 1]
                voxels[d++] = held[s + blue]
              }
            else if (step === 1)
              voxels.set(held.subarray(row, row + x.count), to)
            else
              for (let v = 0, s = row; v < x.count; v++, s += step)
                voxels[to + v] = held[s]
          }
        }
        out.push(voxels)
      }
      return out
    },
  }))
}

/** Every image below `element`, named by its folders. */
function imagesIn(
  element: XmlNode,
  folder = '',
): { name: string; image: XmlNode; block: string }[] {
  return nodesAt(element, 'Children', 'Element').flatMap((child) => {
    const name = folder + (child.attributes.Name ?? '')
    return [...imageOf(child, name), ...imagesIn(child, `${name}/`)]
  })
}

const imageOf = (element: XmlNode, name: string) =>
  nodesAt(element, 'Data', 'Image').map((image) => ({
    name,
    image,
    block: nodesAt(element, 'Memory')[0]?.attributes.MemoryBlockID ?? '',
  }))

export async function openLif(file: Blob): Promise<MicroscopyImage[]> {
  const cursor = new Cursor(file)
  const first = await cursor.document()
  if (first === 'LMS_Object_File') {
    // LOF: one image, its pixels before its description.
    const view = await cursor.read(19, 0, 5, 10)
    const block = { at: cursor.at, size: Number(view.getBigUint64(11, true)) }
    cursor.at += block.size
    const root = parseXml(await cursor.document())
    const element =
      nodesAt(root, 'LMSDataContainerHeader', 'Element')[0] ?? root
    return openEach(
      imageOf(element, element.attributes.Name ?? ''),
      ({ image, name }) => openImage(file, image, block, name),
    )
  }
  const root = nodesAt(parseXml(first), 'LMSDataContainerHeader')[0]
  if (!root) throw new Error('LIF: this Leica file holds no images itself')
  const blocks = await readBlocks(file, cursor, Number(root.attributes.Version))
  const elements = nodesAt(root, 'Element')
  return openEach(
    elements.flatMap((element) => [
      ...imageOf(element, element.attributes.Name ?? ''),
      ...imagesIn(element),
    ]),
    ({ image, name, block }) => openImage(file, image, blocks.get(block), name),
  )
}
