// CPU micro-benchmark of the drawing undo snapshot and restore (#984).
// Usage: bun packages/niivue/benchmarks/undo-bench.ts
// Median of 9 runs on a 1057x1024x116 drawing (the issue's lightsheet volume),
// a pen-sized and a slice-wide edit, at two brick sizes, against the whole-volume RLE.

import { decodeRLE, encodeRLE } from '../src/drawing/rle'
import {
  applyDrawUndo,
  emptyDrawUndo,
  encodeDrawUndo,
} from '../src/drawing/undoBricks'
import type { VoxelBox } from '../src/drawing/voxelBox'

const dims = [1057, 1024, 116] as const
const bitmap = new Uint8Array(dims[0] * dims[1] * dims[2])
// Labelled slab so bricks are not all empty.
bitmap.fill(1, dims[0] * dims[1] * 40, dims[0] * dims[1] * 60)

function median(fn: () => void): number {
  const t: number[] = []
  fn()
  for (let i = 0; i < 9; i++) {
    const t0 = performance.now()
    fn()
    t.push(performance.now() - t0)
  }
  return t.sort((a, b) => a - b)[4]
}

const ms = (v: number) => v.toFixed(2).padStart(8)
const whole = encodeRLE(bitmap)
console.log(`whole volume: snapshot ${ms(median(() => encodeRLE(bitmap)))} ms`)
console.log(
  `whole volume: undo     ${ms(median(() => bitmap.set(decodeRLE(whole, bitmap.length))))} ms`,
)

const edits: [string, VoxelBox][] = [
  ['pen 20x20x1', { min: [500, 500, 50], max: [519, 519, 50] }],
  ['slice-wide', { min: [0, 0, 50], max: [1056, 1023, 50] }],
]
for (const brick of [32, 64]) {
  const base = encodeDrawUndo(bitmap, dims, null, 'all', brick)
  console.log(
    `brick ${brick}: first snapshot ${ms(median(() => encodeDrawUndo(bitmap, dims, null, 'all', brick)))} ms`,
  )
  console.log(
    `brick ${brick}: empty seed     ${ms(median(() => emptyDrawUndo(dims, brick)))} ms`,
  )
  for (const [name, box] of edits) {
    const snap = () => encodeDrawUndo(bitmap, dims, base, box, brick)
    const undo = () =>
      applyDrawUndo(base, bitmap, dims, base, box, false, brick)
    console.log(
      `brick ${brick}: ${name.padEnd(12)} snapshot ${ms(median(snap))} ms, undo ${ms(median(undo))} ms`,
    )
  }
}
