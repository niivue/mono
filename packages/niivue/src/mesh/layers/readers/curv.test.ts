import { expect, test } from 'bun:test'
import { read } from './curv'

test('aLeadingNaNStillInvertsTheOtherVertices', () => {
  const values = [Number.NaN, 1, 3]
  const view = new DataView(new ArrayBuffer(15 + 4 * values.length))
  view.setUint32(0, 0xffffff00)
  view.setUint32(3, values.length)
  view.setUint32(11, 1)
  values.forEach((v, i) => {
    view.setFloat32(15 + 4 * i, v)
  })
  expect([...read(view.buffer, values.length).values]).toEqual([
    Number.NaN,
    1,
    0,
  ])
})
