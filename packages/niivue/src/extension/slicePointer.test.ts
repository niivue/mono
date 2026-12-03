import { expect, spyOn, test } from 'bun:test'
import * as NVTransforms from '@/math/NVTransforms'
import NiiVue from '@/NVControl'
import * as Layout from '@/view/NVSliceLayout'
import { computeSlicePointerEvent } from './context'

// A bounded instance on a shared canvas: events are bounds-local, and a press
// over the sibling's half is not ours.
test('computeSlicePointerEvent uses bounds-local pixels for a bounded instance', () => {
  const pick = spyOn(Layout, 'screenSlicePick').mockImplementation(
    () => [0, 0, 0] as never,
  )
  const toVox = spyOn(NVTransforms, 'mm2vox').mockImplementation(
    () => [1, 2, 3] as never,
  )
  try {
    const nv = new NiiVue({
      backend: 'webgl2',
      devicePixelRatio: 1,
      bounds: [
        [0.5, 0],
        [1, 1],
      ],
    })
    nv.canvas = {
      width: 400,
      height: 200,
      getBoundingClientRect: () => ({
        left: 0,
        top: 0,
        width: 400,
        height: 200,
      }),
    } as never
    const hits: number[][] = []
    nv.view = {
      hitTest: (x: number, y: number) => {
        hits.push([x, y])
        return { isRender: false, sliceType: 0, tileIndex: 0 }
      },
      screenSlices: [],
    } as never
    nv.model.volumes = [
      { matRAS: new Float32Array(16), dimsRAS: [3, 10, 10, 10] },
    ] as never
    const at = (clientX: number) =>
      computeSlicePointerEvent(nv, { clientX, clientY: 50 } as PointerEvent)

    const inside = at(300)
    expect(hits).toEqual([[100, 50]])
    expect(inside?.canvasX).toBe(100)
    expect(inside?.voxel).toEqual([1, 2, 3])
    expect(at(100)).toBeNull()
    expect(hits).toHaveLength(1)
  } finally {
    pick.mockRestore()
    toVox.mockRestore()
  }
})
