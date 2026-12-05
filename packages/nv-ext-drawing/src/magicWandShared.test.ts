import { expect, mock, test } from 'bun:test'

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
mock.module('@niivue/niivue', () => ({ NVWorker: class {} }))
const { MagicWandShared } = await import('./index')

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
