/**
 * Nikon ND2 from before 2009: a JPEG 2000 file with one codestream per channel
 * and frame, and the metadata tree of later versions as XML. Layout from Python
 * `nd2` (BSD-3).
 */
import type { DecodedFrameSamples, FrameDecoder } from '@niivue/dcm2niix'
import { NiiDataType } from '@niivue/niivue'
import { type ClxTree, getNumber, getTree, parseClx } from './clx'
import { imagesOf, readChannels } from './nd2'
import { readBytes } from './stack'
import type { MicroscopyImage } from './volumes'

const MAP_SIGNATURE = 'LABORATORY IMAGING ND BOX MAP 00'
const latin1 = new TextDecoder('latin1')

/** The longest side dcm2niix decodes. */
const MAX_SIDE = 2048

/** Playback keeps the workers; then they stop, or Node and Bun never exit. */
const IDLE_MS = 2000

const startDecoder = () =>
  import('@niivue/dcm2niix').then(
    (m) => m.createFrameDecoder({ workers: 2 }),
    (cause) => {
      throw new Error('ND2: files from before 2009 need @niivue/dcm2niix', {
        cause,
      })
    },
  )

interface Pool {
  decoder: Promise<FrameDecoder>
  active: number
}
let pool: Pool | undefined
let idle: ReturnType<typeof setTimeout> | undefined

const stop = ({ decoder }: Pool) =>
  decoder.then(
    (d) => d.terminate(),
    () => {},
  )

/** Dead workers do not come back; a bad plane or a full queue leaves them be. */
const isWorkerFailure = (error: unknown) =>
  error instanceof Error &&
  error.name === 'Error' &&
  !error.message.startsWith('frame decoder ')

async function decode(
  codestream: ArrayBuffer,
  isRetry = false,
): Promise<DecodedFrameSamples> {
  pool ??= { decoder: startDecoder(), active: 0 }
  const mine = pool
  clearTimeout(idle)
  mine.active++
  try {
    return await (await mine.decoder).decode(codestream, { output: 'samples' })
  } catch (error) {
    if (!isWorkerFailure(error)) throw error
    if (pool === mine) pool = undefined
    if (isRetry) throw error
    return decode(codestream, true)
  } finally {
    if (!--mine.active) {
      // A replaced pool stops only now, when its other reads are done.
      if (pool !== mine) void stop(mine)
      else
        idle = setTimeout(() => {
          pool = undefined
          void stop(mine)
        }, IDLE_MS)
    }
  }
}

/** Where each box starts, by Nikon's label; pixels by their JPEG 2000 type. */
async function readBoxMap(file: Blob) {
  const footer = await readBytes(file, Math.max(0, file.size - 40), 40)
  if (latin1.decode(new Uint8Array(footer, 0, 32)) !== MAP_SIGNATURE)
    throw new Error('ND2: no box map, the file is incomplete')
  const length = Number(new DataView(footer).getBigUint64(32, true))
  const map = new DataView(await readBytes(file, file.size - length, length))
  const boxes = new Map<string, number[]>()
  const count = map.getUint32(0)
  for (let i = 0, at = 4; i < count; i++, at += 16) {
    const label = (from: number) =>
      latin1.decode(new Uint8Array(map.buffer, from, 4))
    const type = label(at)
    const key = type.startsWith('jp2') ? type : label(at + 4)
    const offset = Number(map.getBigUint64(at + 8, true))
    const held = boxes.get(key)
    if (held) held.push(offset)
    else boxes.set(key, [offset])
  }
  return boxes
}

async function readBox(file: Blob, offset: number) {
  const length = new DataView(await readBytes(file, offset, 4)).getUint32(0)
  if (length < 8) throw new Error('ND2: damaged box')
  return readBytes(file, offset + 8, length - 8)
}

export async function openOldNd2(file: Blob): Promise<MicroscopyImage[]> {
  const boxes = await readBoxMap(file)
  const metadata = async (...names: string[]): Promise<ClxTree> => {
    const offset = names.map((name) => boxes.get(name)?.[0]).find(Boolean)
    if (!offset) return []
    return parseClx(new Uint8Array(await readBox(file, offset)))
  }
  const [header, experiment, picture] = await Promise.all([
    readBox(file, boxes.get('jp2h')?.[0] ?? file.size),
    metadata('AIM1', 'AIMD'),
    metadata('VIMD'),
  ])
  // The first box in the header is ihdr.
  const view = new DataView(header)
  const [height, width] = [view.getUint32(8), view.getUint32(12)]
  const bits = view.getUint8(18) + 1
  if (bits !== 8 && bits !== 16)
    throw new Error(`ND2: ${bits}-bit samples are not supported`)

  if (Math.max(width, height) > MAX_SIDE)
    throw new Error(
      `ND2: JPEG 2000 planes over ${MAX_SIDE} pixels are not supported`,
    )

  const planes = boxes.get('jp2c') ?? []
  const samples =
    getNumber(getTree(picture, 'sPicturePlanes'), 'uiCompCount') || 1
  if (samples > 3 * planes.length)
    throw new Error('ND2: more channels than planes')
  const channels = readChannels(picture, samples)
  const count = Math.floor(planes.length / channels.length)
  return imagesOf(experiment, picture, channels, {
    size: [width, height],
    datatypeCode: bits === 8 ? NiiDataType.DT_UINT8 : NiiDataType.DT_UINT16,
    count,
    has: (index) => index >= 0 && index < count,
    async read(index, wanted, out, slice) {
      await Promise.all(
        wanted.map(async (channel, i) => {
          const at = index * channels.length + channels.indexOf(channel)
          const plane = await decode(await readBox(file, planes[at]))
          const { samples } = plane
          if (
            plane.width !== width ||
            plane.height !== height ||
            plane.components !== channel.samples ||
            samples.BYTES_PER_ELEMENT * 8 !== bits
          )
            throw new Error('ND2: a plane differs from the image size')
          out[i].set(samples, slice * samples.length)
        }),
      )
    },
  })
}
