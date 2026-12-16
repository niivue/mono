import { expect, mock, test } from 'bun:test'
import type { DrawingDims } from './processing/drawing'
import {
  type MagicWandOptions,
  magicWand as magicWandCore,
} from './processing/magicWand'

// A stand-in worker that answers only when the test says so.
const posted: { gen: number }[] = []
let fake: FakeWorker
class FakeWorker extends EventTarget {
  constructor() {
    super()
    fake = this
  }
  postMessage(msg: { type: string; gen: number }) {
    if (msg.type === 'magicWandShared') posted.push(msg)
  }
  answer(gen: number) {
    const data = { type: 'magicWandSharedResult', gen, result: { gen } }
    this.dispatchEvent(new MessageEvent('message', { data }))
  }
  terminate() {}
}
mock.module('./worker?worker&inline', () => ({ default: FakeWorker }))
// index.ts imports NVWorker; mocking it keeps this test free of a niivue build.
// The stand-in bridge records each request and answers a magicWand one by
// running the fill here, as the worker's handler does.
const requests: Record<string, unknown>[] = []
class FakeBridge {
  async execute(msg: Record<string, unknown>) {
    requests.push(msg)
    const drawBitmap = new Uint8Array(msg.drawBitmap as ArrayBuffer)
    const result = magicWandCore(
      msg.seed as [number, number, number],
      drawBitmap,
      msg.dims as DrawingDims,
      new Float32Array(msg.imageData as ArrayBuffer),
      msg.options as MagicWandOptions,
      undefined,
      (msg.voxelSizeMM as [number, number, number]) ?? undefined,
    )
    return { drawBitmap: drawBitmap.buffer, result }
  }
}
mock.module('@niivue/niivue', () => ({ NVWorker: FakeBridge }))
const { MagicWandShared, magicWandRegion } = await import('./index')

test('concurrent shared previews each get their own answer', async () => {
  const dims = { dimX: 2, dimY: 1, dimZ: 1 }
  const wand = new MagicWandShared(dims, [0, 0], new Uint8Array(2))
  const first = wand.preview([0, 0, 0])
  const second = wand.preview([1, 0, 0])
  fake.answer(posted[0].gen)
  fake.answer(posted[1].gen)
  expect(await first).toBeNull() // overwritten by the newer request
  expect(await second).toEqual({ gen: posted[1].gen } as never)
  const pending = wand.preview([0, 0, 0])
  wand.dispose()
  expect(await pending).toBeNull()
})

test('magicWandRegion sends only the reach of the wand to the worker', async () => {
  const dims = { dimX: 20, dimY: 20, dimZ: 6 }
  const n = dims.dimX * dims.dimY * dims.dimZ
  const at = (x: number, y: number, z: number) => x + 20 * (y + 20 * z)
  const image = new Float32Array(n).fill(50)
  image[at(11, 10, 3)] = 90 // a wall the fill stops at
  const bitmap = new Uint8Array(n)
  bitmap[at(9, 10, 3)] = 5 // an existing label inside the box
  const options = { tolerance: 5, is2D: true, sliceAxis: 0, maxDistanceMM: 2 }
  const seed: [number, number, number] = [10, 10, 3]

  const boxesRead: unknown[] = []
  for (const source of [
    image,
    (box: { min: number[]; max: number[] }) => {
      boxesRead.push(box)
      // The 5 x 5 x 1 box of the image, as ctx.backgroundVolume.imgRASRegion gives.
      const out = new Float32Array(25)
      let o = 0
      for (let y = box.min[1]; y <= box.max[1]; y++)
        for (let x = box.min[0]; x <= box.max[0]; x++)
          out[o++] = image[at(x, y, box.min[2])]
      return out
    },
  ]) {
    requests.length = 0
    const region = await magicWandRegion(seed, bitmap, dims, source, options)
    if (!region) throw new Error('no region')
    expect(region.box).toEqual({ min: [8, 8, 3], max: [12, 12, 3] })
    // The request carries the box, not the volume, and a seed relative to it.
    expect(requests[0].dims).toEqual({ dimX: 5, dimY: 5, dimZ: 1 })
    expect(requests[0].seed).toEqual([2, 2, 0])
    expect((requests[0].imageData as ArrayBuffer).byteLength).toBe(25 * 4)
    // Same fill as the whole volume gives, cut to the box.
    const whole = bitmap.slice()
    const expected = magicWandCore(seed, whole, dims, image, options)
    expect(region.result.filledCount).toBe(expected.filledCount)
    const cut = (b: Uint8Array) => {
      const out: number[] = []
      for (let y = 8; y <= 12; y++)
        for (let x = 8; x <= 12; x++) out.push(b[at(x, y, 3)])
      return out
    }
    expect([...region.voxels]).toEqual(cut(whole))
    expect([...region.before]).toEqual(cut(bitmap))
    expect(region.before[2 * 5 + 1]).toBe(5)
    expect(bitmap[at(10, 10, 3)]).toBe(0) // the drawing itself is not written
  }
  expect(boxesRead).toEqual([{ min: [8, 8, 3], max: [12, 12, 3] }])
  expect(await magicWandRegion([20, 0, 0], bitmap, dims, image)).toBeNull()
})
