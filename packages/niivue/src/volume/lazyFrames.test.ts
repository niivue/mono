import { expect, test } from 'bun:test'
import { constants, deflateRawSync, gzipSync } from 'node:zlib'
import NiiVue from '@/index'
import { niftiBytes } from '@/testing/headless'
import { readHeader } from './readers/nii'

// 40 frames of 128 KiB: some noise, so that gzip writes many blocks, and the
// frame number.
const [NX, NY, NZ, FRAMES] = [64, 64, 16, 40]
const N = NX * NY * NZ
const valueAt = (i: number) =>
  i % N === 0 ? Math.floor(i / N) : (Math.imul(i, 2654435761) >>> 20) % 500
const nii = niftiBytes({
  dims: [NX, NY, NZ, FRAMES],
  datatype: 'uint16',
  voxel: valueAt,
})
const gz = new Uint8Array(gzipSync(nii))

/** Serves `bytes` in small pieces; `starts` records where each request began. */
function server(
  bytes: Uint8Array,
  { hasRanges = true, dropAt = Infinity } = {},
) {
  const starts: number[] = []
  const fetchImpl = (async (_url: string, init?: RequestInit) => {
    const range = new Headers(init?.headers).get('range')
    const start = hasRanges ? Number(range?.match(/^bytes=(\d+)-$/)?.[1]) : 0
    starts.push(start)
    let at = start
    const isFirst = starts.length === 1
    const body = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          if (at >= bytes.length) return controller.close()
          if (isFirst && at >= dropAt)
            return controller.error(new TypeError('network error'))
          controller.enqueue(bytes.slice(at, at + 10_007))
          at += 10_007
        },
      },
      { highWaterMark: 0 },
    )
    return new Response(body, {
      status: hasRanges ? 206 : 200,
      headers: { 'content-length': `${bytes.length - start}` },
    })
  }) as unknown as typeof fetch
  return { starts, fetchImpl }
}

async function load(options: object): Promise<NiiVue> {
  const nv = new NiiVue({ backend: 'webgl2' })
  await nv.loadVolumes([
    { url: 'https://x.test/bold.nii.gz', isLazy4D: true, ...options },
  ])
  return nv
}

async function expectFrame(nv: NiiVue, frame: number): Promise<void> {
  const [volume] = nv.volumes
  expect(await nv.setFrame4D(volume.id, frame)).toBe(frame)
  const expected = Uint16Array.from({ length: N }, (_, i) =>
    valueAt(frame * N + i),
  )
  expect(volume.img).toEqual(expected)
}

test('frames of a gzip file are read on demand, and again from a nearby point', async () => {
  const { starts, fetchImpl } = server(gz)
  const nv = await load({ fetchImpl })
  expect(nv.volumes[0].frameSource?.count).toBe(FRAMES)
  expect(nv.volumes[0].nFrame4D).toBe(1)
  await expectFrame(nv, 0)
  await expectFrame(nv, 1)
  await expectFrame(nv, 35)
  expect(starts).toEqual([0])
  await expectFrame(nv, 30)
  expect(starts.length).toBe(2)
  expect(starts[1]).toBeGreaterThan(gz.length / 2)
  await expectFrame(nv, 2)
  await expectFrame(nv, 39)
})

test('an uncompressed file needs no search', async () => {
  const { starts, fetchImpl } = server(nii)
  const nv = await load({ url: 'https://x.test/bold.nii', fetchImpl })
  await expectFrame(nv, 30)
  expect(starts).toEqual([0, 352 + 30 * N * 2])
})

test('a dropped connection continues from a point', async () => {
  const { starts, fetchImpl } = server(gz, { dropAt: gz.length / 2 })
  const nv = await load({ fetchImpl })
  await expectFrame(nv, 35)
  expect(starts.length).toBe(2)
  expect(starts[1]).toBeGreaterThan(0)
})

test('a server without ranges, or a File, still shows any frame', async () => {
  for (const options of [
    server(gz, { hasRanges: false }),
    { url: new File([gz], 'bold.nii.gz') },
  ]) {
    const nv = await load(options)
    await expectFrame(nv, 20)
    await expectFrame(nv, 3)
  }
})

test('an index goes straight to a frame', async () => {
  // Odd blocks refer to the one before, so their points need a window. The
  // others are independent, as pingz writes.
  const BLOCK = 2 ** 20
  const parts: Uint8Array[] = [gz.subarray(0, 10)]
  const points: [number, number][] = []
  const windows: Uint8Array[] = []
  let size = 10
  for (let at = 0; at < nii.length; at += BLOCK) {
    points.push([size, at])
    const isLast = at + BLOCK >= nii.length
    const hasWindow = (at / BLOCK) % 2 === 1
    const window = nii.subarray(Math.max(0, at - 32768), at)
    if (hasWindow) windows.push(window)
    const part = deflateRawSync(nii.subarray(at, at + BLOCK), {
      ...(hasWindow && { dictionary: window }),
      finishFlush: isLast ? constants.Z_FINISH : constants.Z_FULL_FLUSH,
    })
    parts.push(part)
    size += part.length
  }
  parts.push(gz.subarray(-8))
  size += 8
  const index = new DataView(new ArrayBuffer(35 + 18 * points.length))
  new Uint8Array(index.buffer).set(new TextEncoder().encode('GZIDX\x01'))
  index.setBigUint64(7, BigInt(size), true)
  index.setBigUint64(15, BigInt(nii.length), true)
  index.setUint32(27, 32768, true)
  index.setUint32(31, points.length, true)
  for (const [i, [compressed, original]] of points.entries()) {
    index.setBigUint64(35 + 18 * i, BigInt(compressed), true)
    index.setBigUint64(43 + 18 * i, BigInt(original), true)
    index.setUint8(52 + 18 * i, i % 2)
  }
  const bytes = new Uint8Array(Buffer.concat(parts))
  const { starts, fetchImpl } = server(bytes)
  const urlIndex = new File(
    [Buffer.concat([new Uint8Array(index.buffer), ...windows])],
    'bold.nii.gzidx',
  )
  const nv = await load({ fetchImpl, urlIndex })
  await expectFrame(nv, 30)
  expect(starts).toEqual([0, points[3][0]])
  await expectFrame(nv, 39)
})

test('every frame of a big-endian file is swapped', async () => {
  const bytes = niftiBytes({
    dims: [2, 2, 2, 3],
    datatype: 'uint16',
    voxel: (i) => i,
  })
  new Uint8Array(bytes.buffer, 0, 4).reverse()
  for (let at = 40; at < 76; at += 2) bytes.subarray(at, at + 2).reverse()
  for (let at = 76; at < 124; at += 4) bytes.subarray(at, at + 4).reverse()
  for (let at = 252; at < 256; at += 2) bytes.subarray(at, at + 2).reverse()
  for (let at = 256; at < 328; at += 4) bytes.subarray(at, at + 4).reverse()
  for (let at = 352; at < bytes.length; at += 2)
    bytes.subarray(at, at + 2).reverse()
  const nv = await load({ url: new File([bytes], 'bold.nii') })
  expect(nv.volumes[0].img?.[7]).toBe(7)
  await nv.setFrame4D('bold.nii', 2)
  expect(nv.volumes[0].img?.[7]).toBe(23)
})

test('a fractional vox_offset is rejected before it sizes a read', async () => {
  const bytes = nii.slice(0, 400)
  new DataView(bytes.buffer).setFloat32(108, 352.5, true)
  const lengths: number[] = []
  const read = async (length: number) => {
    lengths.push(length)
    return bytes.slice(0, length)
  }
  expect(await readHeader({ read })).toBeNull()
  expect(lengths).toEqual([348])
})

test('a 3D image loads whole', async () => {
  const bytes = niftiBytes({
    dims: [4, 4, 4],
    datatype: 'uint16',
    voxel: (i) => i,
  })
  const nv = await load({ url: new File([bytes], 'anat.nii') })
  expect(nv.volumes[0].frameSource).toBeUndefined()
  expect(nv.volumes[0].img?.[5]).toBe(5)
})
