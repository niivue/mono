// CPU benchmark of the multi-LOD octree planner (`chunkVolumeMultiLOD`), no GPU.
// Usage: BUN_RUNTIME_TRANSPILER_CACHE_PATH=0 bun packages/niivue/benchmarks/planner-bench.ts [case] [module]
// Prints the median and min-max of 7 runs (after 1 warm-up; the warm-up alone
// when it takes over 5 s), the brick count,
// the process's peak RSS and heap. Give one case per process for a clean peak
// RSS; `module` points at another copy of chunking.ts (e.g. main's) to compare.
// The pyramids are MICrONS minnie65 EM (8 nm and 64 nm finest), BigBrain 20 um
// and an 8-level slide. The focus is the crosshair off-centre (off cell
// boundaries, as `focusCenterBiased` keeps it) with NVChunkedVolume's radii: `view2d` is a 2D
// view at zoom 1 (per-axis sqrt(3)/2 x extent), `view2dZoom8` the same zoomed
// 8x, `render` the 3D render view (scalar `cellEdge`).

import { resolve } from 'node:path'

type Vec3 = [number, number, number]
const halve = (d: Vec3, n: number): Vec3[] =>
  Array.from(
    { length: n },
    (_, i) => d.map((x) => Math.ceil(x / 2 ** i)) as Vec3,
  )
const microns: Vec3[] = [
  [212992, 180224, 13088],
  [106496, 90112, 13088],
  [53248, 45056, 13088],
  [26624, 22528, 13088],
  ...halve([13312, 11264, 6544], 5),
]
const pyramids: Record<string, Vec3[]> = {
  microns8nm: microns,
  microns64nm: microns.slice(3),
  bigbrain: halve([6572, 7404, 5711], 7),
  slide: halve([16821, 7494, 2070], 8),
}
// The reproducer's byte-only shape, and NVChunkedVolume's WebGPU / WebGL2 ones.
const budgets: Record<string, [number, Record<string, number | Vec3>]> = {
  bytes: [
    2048,
    {
      cellEdge: 128,
      haloSize: [3, 3, 3],
      budgetBytes: 1.5 * 2 ** 30,
      bytesPerVoxel: 4,
    },
  ],
  webgpu: [
    256,
    {
      cellEdge: 128,
      maxBricks: 240,
      budgetBytes: 4 * 2 ** 30,
      bytesPerVoxel: 4,
    },
  ],
  webgl2: [
    256,
    {
      cellEdge: 128,
      maxBricks: 240,
      budgetBytes: 1280 * 2 ** 20,
      bytesPerVoxel: 4,
    },
  ],
}

const [only, modulePath = '../src/volume/chunking'] = process.argv.slice(2)
const { chunkVolumeMultiLOD } = await import(
  modulePath.startsWith('.') ? modulePath : resolve(modulePath)
)

for (const [pn, dims] of Object.entries(pyramids))
  for (const radiusName of ['view2d', 'view2dZoom8', 'render'])
    for (const [bn, [deviceLimit, options]] of Object.entries(budgets)) {
      const name = `${pn}/${radiusName}/${bn}`
      if (only && only !== name) continue
      const d = dims[0]
      const k = Math.sqrt(3) / 2
      const focus = {
        center: [d[0] / 2 + 40, d[1] / 2 + 20, d[2] / 2 + 30],
        radius:
          radiusName === 'render'
            ? 128
            : d.map((x) => (x * k) / (radiusName === 'view2d' ? 1 : 8)),
        reserveCenter: [d[0] / 2, d[1] / 2, d[2] / 2],
      }
      let bricks = 0
      const run = () => {
        bricks = chunkVolumeMultiLOD(dims, focus, deviceLimit, options).chunks
          .length
      }
      // The warm-up is the one sample when it takes over 5 s (main's planner).
      const t: number[] = []
      for (let i = 0; i < 8 && !(i === 1 && t[0] > 5000); i++) {
        const t0 = performance.now()
        run()
        t.push(performance.now() - t0)
      }
      if (t.length > 1) t.shift()
      t.sort((a, b) => a - b)
      const mid = t[t.length >> 1]
      const last = t[t.length - 1]
      const mib = (bytes: number) => (bytes / 2 ** 20).toFixed(0)
      console.log(
        `${name}: ${mid.toFixed(1)} ms (${t[0].toFixed(1)}-${last.toFixed(1)}), ${bricks} bricks, ` +
          `peak RSS ${mib(process.resourceUsage().maxRSS * 1024)} MiB, heap ${mib(process.memoryUsage().heapUsed)} MiB`,
      )
    }
