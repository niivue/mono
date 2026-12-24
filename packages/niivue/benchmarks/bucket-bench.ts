// CPU benchmark of the paint bucket (no GPU, no DOM).
// Usage: bun packages/niivue/benchmarks/bucket-bench.ts
// Median of 7 runs (after 2 warm-ups). `stack` is the per-pixel JS-array
// fill the slide bucket used before the scanline kernel; it is kept here
// only as the baseline.

import { bucketFill } from '../src/drawing/penTool'

function stackFill(img: Uint8Array, w: number, seed: number, pen: number) {
  const target = img[seed]
  const stack = [seed]
  img[seed] = pen
  while (stack.length > 0) {
    const i = stack.pop() as number
    const x = i % w
    if (x > 0 && img[i - 1] === target) {
      img[i - 1] = pen
      stack.push(i - 1)
    }
    if (x < w - 1 && img[i + 1] === target) {
      img[i + 1] = pen
      stack.push(i + 1)
    }
    if (i - w >= 0 && img[i - w] === target) {
      img[i - w] = pen
      stack.push(i - w)
    }
    if (i + w < img.length && img[i + w] === target) {
      img[i + w] = pen
      stack.push(i + w)
    }
  }
}

// A raster with comb walls, so the fill winds through many runs.
function raster(w: number, h: number): Uint8Array {
  const img = new Uint8Array(w * h)
  for (let x = 64; x < w; x += 64) {
    const gapTop = (x / 64) % 2 === 0
    for (let y = gapTop ? 8 : 0; y < (gapTop ? h : h - 8); y++)
      img[x + y * w] = 9
  }
  return img
}

function median(fresh: () => Uint8Array, fn: (img: Uint8Array) => void) {
  const t: number[] = []
  for (let i = 0; i < 9; i++) {
    const img = fresh()
    const t0 = performance.now()
    fn(img)
    if (i >= 2) t.push(performance.now() - t0)
  }
  return t.sort((a, b) => a - b)[3].toFixed(1)
}

const cases: [string, number, number, number][] = [
  ['2D 8192x8192', 8192, 8192, 1],
  ['3D 256x256x160', 256, 256, 160],
]
for (const [name, w, h, d] of cases) {
  const fresh = () => (d === 1 ? raster(w, h) : new Uint8Array(w * h * d))
  const scan = median(fresh, (img) =>
    bucketFill(img, [3, w, h, d], [0, 0, 0], 1),
  )
  const line =
    d === 1
      ? `, stack ${median(fresh, (img) => stackFill(img, w, 0, 1))} ms`
      : ''
  console.log(`${name}: scanline ${scan} ms${line}`)
}
