/**
 * Olympus / Evident OIR: raw planes, each in one or more blocks, for one
 * detector, wavelength, slice and time point. Layout from Python `oirfile` (BSD-3).
 */
import { NiiDataType } from '@niivue/niivue'
import { type Plane, pathOf, readBytes, stackOf } from './stack'
import type { MicroscopyImage } from './volumes'
import { nodesNamed, parseXml, textAt, type XmlNode } from './xml'

const METADATA = 0
const FRAME_PROPERTIES = 1
const NAME = 3
const PIXELS = 4
const latin1 = new TextDecoder('latin1')

const DATATYPES: Record<number, number> = {
  1: NiiDataType.DT_UINT8,
  2: NiiDataType.DT_UINT16,
  4: NiiDataType.DT_FLOAT32,
}

/** The first document in `block` whose root has the namespace `prefix`. */
function findDocument(block: ArrayBuffer, prefix: string): XmlNode | undefined {
  const text = new TextDecoder().decode(block)
  // Color tables of megabytes sit between the documents.
  for (let at = text.indexOf('<?xml'); at >= 0; ) {
    const next = text.indexOf('<?xml', at + 5)
    const document = text.slice(at, next < 0 ? undefined : next)
    if (document.slice(0, 200).includes(`<${prefix}:`))
      return parseXml(document)
    at = next
  }
}

/** The display color of each channel id: the top of its color table. */
function readColors(block: ArrayBuffer) {
  const colors = new Map<string, [number, number, number]>()
  // Each table follows the id of its channel and a 4-byte length.
  const documents = latin1.decode(block).split('<?xml')
  for (const [i, table] of documents.entries()) {
    const id = documents[i - 1]?.slice(-40, -4)
    const end = table.indexOf('</lut:data>')
    if (!id || colors.has(id) || end < 0) continue
    if (!table.includes('<lut:linear>true<')) continue
    // Entries are RRGGBB00.
    const rgb = Number.parseInt(table.slice(end - 8, end - 2), 16)
    if (rgb) colors.set(id, [rgb >> 16, (rgb >> 8) & 255, rgb & 255])
  }
  return colors
}

const numberOf = (node: XmlNode | undefined, tag: string) =>
  Number(nodesNamed(node, tag)[0]?.text)

/** The files a long recording `name.oir` goes on in: `name_00001`, `name_00002`... */
function continuationsOf(file: Blob, beside: Iterable<File>): File[] {
  if (!(file instanceof File)) return []
  const byPath = new Map([...beside].map((f) => [pathOf(f), f]))
  const stem = pathOf(file).replace(/\.oir$/i, '')
  const found: File[] = []
  for (;;) {
    const part = String(found.length + 1).padStart(5, '0')
    const next = byPath.get(`${stem}_${part}`)
    if (!next) return found
    found.push(next)
  }
}

async function readBlocks(file: Blob) {
  const header = new DataView(await readBytes(file, 0, 48))
  const size = Number(header.getBigUint64(32, true))
  const indexAt = Number(header.getBigUint64(40, true))
  const index = new DataView(await readBytes(file, indexAt, size - indexAt))
  if (index.getUint32(0, true) !== 0xffffffff)
    throw new Error('OIR: the block index is damaged')
  const offsets: number[] = []
  for (let at = 4; at + 8 <= index.byteLength; at += 8) {
    const offset = Number(index.getBigUint64(at, true))
    if (!offset || offset > size) break
    offsets.push(offset)
  }

  // A name of about 60 bytes comes in the same read as its header.
  return Promise.all(
    offsets.map(async (offset) => {
      const bytes = await file.slice(offset, offset + 256).arrayBuffer()
      const view = new DataView(bytes)
      const type = view.getUint32(4, true)
      return {
        file,
        at: offset + 8,
        length: view.getUint32(0, true),
        type,
        name:
          type === NAME
            ? latin1.decode(new Uint8Array(bytes, 20, view.getUint32(16, true)))
            : '',
      }
    }),
  )
}

export async function openOir(
  file: Blob,
  beside: Iterable<File> = [],
): Promise<MicroscopyImage[]> {
  // The first file describes the whole recording.
  const blocks = (
    await Promise.all([file, ...continuationsOf(file, beside)].map(readBlocks))
  ).flat()

  const readDocument = async (type: number, prefix: string) => {
    for (const b of blocks.filter((b) => b.type === type)) {
      const block = await readBytes(b.file, b.at, b.length)
      const node = findDocument(block, prefix)
      if (node) return { node, block }
    }
  }
  const [properties, settings] = await Promise.all([
    readDocument(FRAME_PROPERTIES, 'lsmframe'),
    readDocument(METADATA, 'lsmimage'),
  ])
  const frame = properties?.node
  const scan = settings?.node
  const width = numberOf(frame, 'width')
  const frameHeight = numberOf(frame, 'height')
  const depth = numberOf(frame, 'depth')
  if (!width || !frameHeight) throw new Error('OIR: the image size is missing')
  const datatypeCode = DATATYPES[depth]
  if (!datatypeCode)
    throw new Error(`OIR: ${depth} bytes per sample is not supported`)

  // Named like l001z001t001_0_1_<detector id>_<part>; a name precedes its pixels.
  const parts = new Map<
    string,
    { t: number; z: number; l: number; id: string; blocks: typeof blocks }
  >()
  for (const [i, { name }] of blocks.entries()) {
    const pixels = blocks[i + 1]
    if (!name || name.startsWith('REF_') || pixels?.type !== PIXELS) continue
    const place = /^(.*?)(?:_\d+_\d+)?_([\da-f-]+)_\d+$/.exec(name)
    if (!place) continue
    const on = (axis: string) =>
      Number(new RegExp(`${axis}(\\d+)`).exec(place[1])?.[1] ?? 0)
    const [t, z, l, id] = [on('t'), on('z'), on('l'), place[2]]
    const plane = { t, z, l, id, blocks: [pixels] }
    const key = `${t} ${z} ${l} ${id}`
    const held = parts.get(key)
    if (held) held.blocks.push(pixels)
    else parts.set(key, plane)
  }
  const planes = [...parts.values()]
  if (!planes.length) throw new Error('OIR: the file holds no image')

  // The settings list channels that were not recorded too.
  const used = new Set(planes.map((p) => p.id))
  const described = nodesNamed(scan, 'channel').filter((n) =>
    used.has(n.attributes.id),
  )
  const orderOf = (id: string) =>
    Number(
      described.find((n) => n.attributes.id === id)?.attributes.order ?? 1e9,
    )
  const ids = [...used].sort().sort((a, b) => orderOf(a) - orderOf(b))

  const stated = nodesNamed(scan, 'axis').filter(
    ({ attributes: { enable, paramEnable } }) =>
      enable === 'true' && paramEnable !== 'false',
  )
  const axisNamed = (axis: string) =>
    stated.find((n) => textAt(n, 'axis') === axis)
  const count = (axis: string) =>
    Number(textAt(axisNamed(axis), 'maxSize')) || 1
  const bytesOf = (plane: (typeof planes)[number]) =>
    plane.blocks.reduce((sum, b) => sum + b.length, 0)
  // One line scanned over and over: the rows are the time points, and there can
  // be more of them than the frame height says.
  const lines = count('TIMELAPSE')
  const isLineScan =
    lines > 1 &&
    planes.every(
      (p) => p.t === planes[0].t && bytesOf(p) === lines * width * depth,
    )
  const height = isLineScan ? lines : frameHeight
  const expected =
    count('ZSTACK') * count('LAMBDA') * (isLineScan ? 1 : lines) * ids.length
  const planeBytes = width * height * depth
  // The last one can go on in a missing file.
  const whole = planes.filter((p) => bytesOf(p) >= planeBytes).length
  if (whole < expected)
    throw new Error(
      `OIR: holds ${whole} of ${expected} planes: it was stopped early, or files it goes on in (name_00001...) are missing`,
    )

  const length = nodesNamed(described[0] ?? scan, 'length')[0]
  const [sx, sy, sz] = ['x', 'y', 'z'].map((axis) =>
    Number(textAt(length, axis)),
  )
  // Each wavelength of a lambda scan is a channel.
  const lambda = axisNamed('LAMBDA')
  const [firstNm, stepNm] = ['startPosition', 'step'].map((tag) =>
    Number(textAt(lambda, tag)),
  )
  const waves = [...new Set(planes.map((p) => p.l))].sort((a, b) => a - b)
  const isLambdaScan = waves.length > 1
  const colors = settings && readColors(settings.block)
  return [
    stackOf(
      planes.map(
        (plane): Plane => ({
          t: plane.t,
          c: waves.indexOf(plane.l) * ids.length + ids.indexOf(plane.id),
          z: plane.z,
          async read() {
            // Before reading: a damaged index can list a block many times.
            if (bytesOf(plane) !== planeBytes)
              throw new Error('OIR: a plane has an unexpected size')
            return new Blob(
              await Promise.all(
                plane.blocks.map((b) => readBytes(b.file, b.at, b.length)),
              ),
            ).arrayBuffer()
          },
        }),
      ),
      {
        name: '',
        size: [width, height],
        spacingUm:
          sx > 0 && sy > 0 && !isLineScan ? [sx, sy, sz > 0 ? sz : sx] : null,
        channels: waves.flatMap((l) =>
          ids.map((id, c) => {
            const detector =
              described
                .filter((n) => n.attributes.id === id)
                .map((n) => textAt(n, 'name'))
                .find(Boolean) ?? `Channel ${c + 1}`
            const wave = stepNm
              ? `${Math.round(firstNm + (l - 1) * stepNm)} nm`
              : `wavelength ${l}`
            return {
              name: !isLambdaScan
                ? detector
                : ids.length > 1
                  ? `${detector} ${wave}`
                  : wave,
              color: colors?.get(id) ?? null,
              datatypeCode,
            }
          }),
        ),
      },
    ),
  ]
}
