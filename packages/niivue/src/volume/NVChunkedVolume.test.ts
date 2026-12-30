import { describe, expect, test } from 'bun:test'
import { mat4, type vec3 } from 'gl-matrix'
import { SLICE_TYPE } from '@/NVConstants'
import type NiiVue from '@/NVControlBase'
import type { NVImage } from '@/NVTypes'
import type {
  ChunkedVolumeFetch,
  ChunkedVolumeSource,
} from './ChunkedVolumeSource'
import type {
  ChunkPlan,
  MultiLodBounds,
  Vec3f,
  Vec3i,
  VolumeChunkDesc,
} from './chunking'
import {
  createSourceRegionReader,
  focusCenterBiased,
  mmToVolumeFraction,
  NVChunkedVolume,
  planForFocus,
  type SourceRegionRead,
} from './NVChunkedVolume'
import { assignUniqueVolumeIds } from './volumeIds'

function req(
  levelIndex: number,
  texOrigin: Vec3i,
  texDims: Vec3i,
  bytesPerVoxel = 2,
): SourceRegionRead {
  return { levelIndex, texOrigin, texDims, bytesPerVoxel, frame: 0 }
}

const opts = {
  budgetBytes: 0,
  maxBricks: 0,
  cellEdge: 64,
  halo: [1, 1, 1] as Vec3i,
  detail: 1,
  minLevel: 0,
  deviceLimit: 256,
  renderCentering: 'none' as const,
  debounceMs: 150,
}

describe('focusCenterBiased', () => {
  test('nudges the focus off cell boundaries and clamps to the volume', () => {
    const c = focusCenterBiased([256, 256, 256], [0.5, 0.5, 0.5], 128)
    // base 128 + asymmetric bias; distinct per axis, all inside the volume.
    expect(c[0]).toBeGreaterThan(128)
    expect(c[0]).not.toBe(c[1])
    expect(c[1]).not.toBe(c[2])
    for (let a = 0; a < 3; a++) expect(c[a]).toBeLessThan(256)
  })

  test('keeps a thin-axis centre inside the volume (extent below the bias band)', () => {
    // Z extent 30 < 2 * bias[2] (~29.44 each side at cellEdge 128): unclamped,
    // Math.min(common - bias, base + bias) goes NEGATIVE on that axis.
    const common: Vec3i = [4096, 4096, 30]
    const c = focusCenterBiased(common, [0.5, 0.5, 0.5], 128)
    for (let a = 0; a < 3; a++) {
      expect(c[a]).toBeGreaterThanOrEqual(0)
      expect(c[a]).toBeLessThanOrEqual(common[a])
    }
    // Too thin for the bias band: the only stable centre is the middle.
    expect(c[2]).toBeCloseTo(15, 6)
  })
})

describe('mmToVolumeFraction', () => {
  // Column-major scale+translate: mm = frac * [10,20,30] + [1,2,3].
  const f2m = mat4.fromValues(10, 0, 0, 0, 0, 20, 0, 0, 0, 0, 30, 0, 1, 2, 3, 1)

  test('inverts frac2mm to recover the texture fraction', () => {
    const frac = mmToVolumeFraction(f2m, [6, 12, 18])
    expect(frac).not.toBeNull()
    for (const v of frac ?? []) expect(v).toBeCloseTo(0.5, 6)
  })

  test('clamps a crosshair outside the volume to [0,1]', () => {
    expect(mmToVolumeFraction(f2m, [999, -999, 18])).toEqual([1, 0, 0.5])
  })

  test('returns null for a singular matrix', () => {
    const singular = mat4.fromValues(
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
    )
    expect(mmToVolumeFraction(singular, [1, 2, 3])).toBeNull()
  })
})

describe('planForFocus', () => {
  const source: ChunkedVolumeSource = {
    datatypeCode: 4,
    levels: [
      { level: 0, shape: [512, 512, 512], spacing: [1, 1, 1] },
      { level: 1, shape: [256, 256, 256], spacing: [2, 2, 2] },
      { level: 2, shape: [128, 128, 128], spacing: [4, 4, 4] },
      { level: 3, shape: [64, 64, 64], spacing: [8, 8, 8] },
    ],
    fetchChunk: async () => new Uint8Array(),
  }

  test('finest bricks cluster near the focus, coarsen outward, under budget', () => {
    const plan = planForFocus(source, [0.2, 0.2, 0.2], 32, {
      ...opts,
      budgetBytes: 512 * 1024 * 1024,
      maxBricks: 240,
    })
    const common = plan.volumeDims
    const focusC = [0.2 * common[0], 0.2 * common[1], 0.2 * common[2]]
    const dist = (c: VolumeChunkDesc): number => {
      const ctr = [
        c.voxelOrigin[0] + c.voxelDims[0] / 2,
        c.voxelOrigin[1] + c.voxelDims[1] / 2,
        c.voxelOrigin[2] + c.voxelDims[2] / 2,
      ]
      return Math.hypot(
        ctr[0] - focusC[0],
        ctr[1] - focusC[1],
        ctr[2] - focusC[2],
      )
    }
    const byLevel = new Map<number, number[]>()
    for (const c of plan.chunks) {
      const l = c.sourceLevel ?? 0
      if (!byLevel.has(l)) byLevel.set(l, [])
      byLevel.get(l)?.push(dist(c))
    }
    const levels = [...byLevel.keys()].sort((a, b) => a - b)
    expect(levels.length).toBeGreaterThan(1) // genuinely mixed resolution
    const mean = (l: number): number => {
      const ds = byLevel.get(l) ?? []
      return ds.reduce((a, b) => a + b, 0) / ds.length
    }
    // Finer level => closer to the focus on average.
    for (let i = 1; i < levels.length; i++) {
      expect(mean(levels[i])).toBeGreaterThan(mean(levels[i - 1]))
    }
    // Budget respected (rgba + gradient = 8 B/voxel over padded textures).
    const bytes = plan.chunks.reduce(
      (s, c) => s + c.texDims[0] * c.texDims[1] * c.texDims[2] * 8,
      0,
    )
    expect(bytes).toBeLessThanOrEqual(512 * 1024 * 1024)
    expect(plan.chunks.length).toBeLessThanOrEqual(240)
  })

  test('thin-Z pyramid: finest bricks still cover the crosshair', () => {
    // Z extent (24) is below the bias band at cellEdge 128 (~29.44); an
    // unclamped focus centre lands OUTSIDE the volume (z = -5.44), inflating
    // every brick's z distance so a small pinned radius with a tight LOD
    // falloff leaves the crosshair region coarser than the finest level.
    const thin: ChunkedVolumeSource = {
      datatypeCode: 4,
      levels: [
        { level: 0, shape: [1024, 1024, 24], spacing: [1, 1, 1] },
        { level: 1, shape: [512, 512, 12], spacing: [2, 2, 2] },
        { level: 2, shape: [256, 256, 6], spacing: [4, 4, 4] },
      ],
      fetchChunk: async () => new Uint8Array(),
    }
    const common: Vec3i = [1024, 1024, 24]
    const center = focusCenterBiased(common, [0.5, 0.5, 0.5], 128)
    for (let a = 0; a < 3; a++) {
      expect(center[a]).toBeGreaterThanOrEqual(0)
      expect(center[a]).toBeLessThanOrEqual(common[a])
    }
    const plan = planForFocus(thin, [0.5, 0.5, 0.5], 4, {
      ...opts,
      cellEdge: 128,
      detail: 0.05,
      budgetBytes: 512 * 1024 * 1024,
      maxBricks: 240,
    })
    const vox = [512, 512, 12] // crosshair position in common-grid voxels
    const at = plan.chunks.filter((c) =>
      [0, 1, 2].every(
        (a) =>
          vox[a] >= c.voxelOrigin[a] &&
          vox[a] < c.voxelOrigin[a] + c.voxelDims[a],
      ),
    )
    expect(at.length).toBeGreaterThan(0)
    // The brick under the crosshair is at the finest level.
    expect(Math.min(...at.map((c) => c.sourceLevel ?? 0))).toBe(0)
  })
})

describe('createSourceRegionReader', () => {
  /** Reads that count, overlap for one macrotask, and fail with `fail` when given. */
  const countingSource = (fail?: Error) => {
    const stats = { calls: 0, active: 0, peak: 0 }
    const source: ChunkedVolumeSource = {
      datatypeCode: 4,
      levels: [{ level: 0, shape: [64, 64, 64], spacing: [1, 1, 1] }],
      fetchChunk: async () => {
        stats.calls++
        stats.peak = Math.max(stats.peak, ++stats.active)
        await new Promise((r) => setImmediate(r))
        stats.active--
        if (fail) throw fail
        return new Uint8Array(8)
      },
    }
    return { source, stats }
  }
  /** `n` distinct regions (distinct texOrigin, so no dedup) fired at once. */
  const loadRegions = (
    load: ReturnType<typeof createSourceRegionReader>,
    n: number,
  ) =>
    Promise.all(
      Array.from({ length: n }, (_, i) => load(req(0, [i, 0, 0], [1, 1, 1]))),
    )

  test('bounds in-flight fetches to maxConcurrentLoads and dedups a repeated region', async () => {
    const { source, stats } = countingSource()
    const load = createSourceRegionReader(source, {
      maxConcurrentLoads: 2,
      retryAttempts: 1,
    })
    await Promise.all([
      loadRegions(load, 8),
      load(req(0, [0, 0, 0], [1, 1, 1])),
    ])
    expect(stats.calls).toBe(8)
    expect(stats.peak).toBe(2)
  })

  test('retries a transient "Failed to fetch" and then succeeds', async () => {
    let attempts = 0
    const source: ChunkedVolumeSource = {
      datatypeCode: 4,
      levels: [{ level: 0, shape: [64, 64, 64], spacing: [1, 1, 1] }],
      fetchChunk: async () => {
        attempts++
        if (attempts === 1) throw new TypeError('Failed to fetch')
        return new Uint8Array(8)
      },
    }
    const load = createSourceRegionReader(source, {
      maxConcurrentLoads: 4,
      retryAttempts: 3,
      retryDelayMs: 1, // not the real 80 ms backoff
    })
    const out = await load(req(0, [0, 0, 0], [1, 1, 1]))
    expect(attempts).toBe(2)
    expect((out as Uint8Array).byteLength).toBe(8)
  })

  // 0, NaN or 0.5 concurrency would never start a read (deadlock); Infinity
  // would drop the flood cap; retryAttempts 0 must still make the first fetch.
  test.each([
    [0, 1, 1],
    [Number.NaN, 0.5, 1],
    [Number.POSITIVE_INFINITY, 1, 1],
    [4, 0, 4],
  ])('clamps maxConcurrentLoads %p, retryAttempts %p to a usable floor', async (maxConcurrentLoads, retryAttempts, peak) => {
    const { source, stats } = countingSource()
    const load = createSourceRegionReader(source, {
      maxConcurrentLoads,
      retryAttempts,
    })
    await loadRegions(load, 5)
    expect(stats.calls).toBe(5)
    expect(stats.peak).toBe(peak)
  })

  test('clamps a non-finite retryAttempts so retries stay bounded', async () => {
    // Infinity: withRetry's loop never ends once the backoff overflows. Race a
    // timer so a regression fails fast rather than spinning the run.
    const { source, stats } = countingSource(new TypeError('Failed to fetch'))
    const load = createSourceRegionReader(source, {
      maxConcurrentLoads: 2,
      retryAttempts: Number.POSITIVE_INFINITY,
    })
    const outcome = await Promise.race([
      Promise.resolve(load(req(0, [0, 0, 0], [1, 1, 1]))).then(
        () => 'resolved',
        () => 'rejected',
      ),
      new Promise((r) => setTimeout(() => r('still retrying'), 500)),
    ])
    expect(outcome).toBe('rejected')
    expect(stats.calls).toBe(1)
  })

  test('a permanently failing fetch rejects the caller with no unhandled rejection', async () => {
    const unhandled: unknown[] = []
    const onUnhandled = (err: unknown): void => {
      unhandled.push(err)
    }
    process.on('unhandledRejection', onUnhandled)
    try {
      const source: ChunkedVolumeSource = {
        datatypeCode: 4,
        levels: [{ level: 0, shape: [8, 8, 8], spacing: [1, 1, 1] }],
        // Non-transient: withRetry throws on the first attempt (retryAttempts 1).
        fetchChunk: async () => {
          throw new Error('permanent 404')
        },
      }
      const load = createSourceRegionReader(source, {
        maxConcurrentLoads: 2,
        retryAttempts: 1,
      })
      await expect(load(req(0, [0, 0, 0], [1, 1, 1]))).rejects.toThrow(
        'permanent 404',
      )
      // The internal cleanup promise settles on a microtask; give it a turn.
      await new Promise((r) => setTimeout(r, 0))
      expect(unhandled).toHaveLength(0)
    } finally {
      process.off('unhandledRejection', onUnhandled)
    }
  })

  test('a cancelled request aborts the source read', async () => {
    let seen: AbortSignal | undefined
    const source: ChunkedVolumeSource = {
      datatypeCode: 4,
      levels: [{ level: 0, shape: [8, 8, 8], spacing: [1, 1, 1] }],
      fetchChunk: (r) =>
        new Promise((_resolve, reject) => {
          seen = r.signal
          r.signal?.addEventListener('abort', () =>
            reject(new DOMException('aborted', 'AbortError')),
          )
        }),
    }
    const load = createSourceRegionReader(source, {
      maxConcurrentLoads: 2,
      retryAttempts: 3,
    })
    const controller = new AbortController()
    const request = {
      ...req(0, [0, 0, 0], [1, 1, 1]),
      signal: controller.signal,
    }
    const pending = load(request)
    await new Promise((r) => setTimeout(r, 0))
    expect(seen?.aborted).toBe(false)
    controller.abort()
    expect(seen?.aborted).toBe(true)
    // An abort is never retried, so it surfaces on the first attempt.
    await expect(pending).rejects.toThrow('aborted')
  })
})

// --- manager: id uniqueness + serialized plan swaps ------------------------

const mgrSource: ChunkedVolumeSource = {
  datatypeCode: 4,
  levels: [
    { level: 0, shape: [256, 256, 256], spacing: [1, 1, 1] },
    { level: 1, shape: [128, 128, 128], spacing: [2, 2, 2] },
    { level: 2, shape: [64, 64, 64], spacing: [4, 4, 4] },
  ],
  fetchChunk: async () => new Uint8Array(),
}

/**
 * Minimal host stub: only what the manager touches for a static-focus refocus.
 * `extra` adds view state (`sliceType`, `pan2Dxyzmm`, ...) for tests that
 * exercise the view-derived `'auto'` radius.
 */
function makeHost(
  swap: (
    id: string,
    plan: ChunkPlan,
    options?: { keepUntilCovered?: boolean },
  ) => Promise<void>,
  extra: Record<string, unknown> = {},
): NiiVue {
  return {
    swapVolumeChunkPlan: swap,
    _registerChunkedVolume: () => {},
    _unregisterChunkedVolume: () => {},
    ...extra,
  } as unknown as NiiVue
}

interface Refocusable {
  focusFrac: Vec3f
  doRefocus(): Promise<void>
}

describe('NVChunkedVolume id + plan-swap routing', () => {
  test('two default-option handles get distinct ids that route swaps correctly', () => {
    const host = makeHost(async () => {})
    const a = new NVChunkedVolume(host, mgrSource, { radius: 16 })
    const b = new NVChunkedVolume(host, mgrSource, { radius: 16 })
    expect(a.id).not.toBe(b.id)
    // Mirror host.swapVolumeChunkPlan's find-first id-or-name lookup: b's id
    // must not match a (whose name is the shared 'streamed volume').
    const vols: NVImage[] = [a.volume, b.volume]
    expect(vols.find((v) => v.id === b.id || v.name === b.id)).toBe(b.volume)
    expect(vols.find((v) => v.id === a.id || v.name === a.id)).toBe(a.volume)
  })
  test("a streamed volume is in mm and keeps the source's unit for export", () => {
    const host = makeHost(async () => {})
    const mm = new NVChunkedVolume(host, mgrSource, { radius: 16 })
    const um = new NVChunkedVolume(
      host,
      { ...mgrSource, xyztUnits: 3 | 16 },
      { radius: 16 },
    )
    expect(mm.volume.hdr.xyzt_units).toBe(10)
    expect(um.volume.hdr.xyzt_units).toBe(2 | 16)
    expect(um.volume.spatialUnit).toBe(3)
  })
  test('the swap policy rides every plan swap', async () => {
    const seen: unknown[] = []
    const host = makeHost(async (_id, _plan, options) => {
      seen.push(options)
    })
    const cv = new NVChunkedVolume(host, mgrSource, {
      radius: 16,
      focus: 'none',
      swapPolicy: 'keepUntilCovered',
    })
    await (cv as unknown as Refocusable).doRefocus()
    cv.setSwapPolicy('replace')
    expect(cv.swapPolicy).toBe('replace')
    await (cv as unknown as Refocusable).doRefocus()
    expect(seen).toEqual([
      { keepUntilCovered: true },
      { keepUntilCovered: false },
    ])
  })

  test('an explicit id the scene already uses follows the suffixed scene id', async () => {
    // The scene keeps ids unique (NVModel.addVolume) and stores a shallow copy.
    const volumes: NVImage[] = [
      { name: 'other', id: 'shared', calMin: 1, calMax: 50 } as NVImage,
    ]
    let mgr: NVChunkedVolume | null = null
    const host = makeHost(async () => {}, {
      volumes,
      addVolume: async (vol: NVImage) => {
        const copy = { ...vol }
        assignUniqueVolumeIds([copy], volumes)
        volumes.push(copy)
        // addVolume's GPU update syncs windows before init adopts the new id.
        mgr?._syncDisplay()
      },
      addEventListener: () => {},
      removeEventListener: () => {},
      _setBaseCoarseFloor: async () => {},
      _updateGLChanged: async () => {},
      isDestroyed: false,
    })
    mgr = new NVChunkedVolume(host, mgrSource, {
      radius: 16,
      id: 'shared',
      calMin: 30,
      calMax: 150,
      coarseFloor: false,
    })
    await mgr.init()
    expect(mgr.volume.calMin).toBe(30) // not the other volume's window
    expect(volumes[1].id).toBe('shared-2')
    expect(mgr.id).toBe('shared-2')
    expect(mgr.volume.id).toBe('shared-2')
    mgr.dispose()
  })
})

describe('NVChunkedVolume deviceLimit default', () => {
  const makeHostWithLimit = (maxTextureDimension3D: number): NiiVue =>
    ({
      opts: { maxTextureDimension3D },
      swapVolumeChunkPlan: async () => {},
      _registerChunkedVolume: () => {},
      _unregisterChunkedVolume: () => {},
    }) as unknown as NiiVue

  test('defaults from the host limit, an explicit option wins, else 256', () => {
    const maxEdge = (mgr: NVChunkedVolume) =>
      Math.max(...mgr.currentPlan.chunks.map((c) => Math.max(...c.texDims)))
    // Default cellEdge (128) would emit texDims up to 130 under the old
    // hardcoded 256; the host's 64 cap must bound every brick edge.
    const host = makeHostWithLimit(64)
    expect(
      maxEdge(new NVChunkedVolume(host, mgrSource, { radius: 16 })),
    ).toBeLessThanOrEqual(64)
    expect(
      maxEdge(
        new NVChunkedVolume(host, mgrSource, { radius: 16, deviceLimit: 32 }),
      ),
    ).toBeLessThanOrEqual(32)
    const fallback = maxEdge(
      new NVChunkedVolume(
        makeHost(async () => {}),
        mgrSource,
        { radius: 16 },
      ),
    )
    expect(fallback).toBeGreaterThan(64)
    expect(fallback).toBeLessThanOrEqual(256)
  })
})

describe("NVChunkedVolume 'auto' radius", () => {
  // 8:1:1 pyramid — the anisotropic case the per-axis 'auto' exists for.
  const thinSource: ChunkedVolumeSource = {
    datatypeCode: 4,
    levels: [
      { level: 0, shape: [1024, 256, 32], spacing: [1, 1, 1] },
      { level: 1, shape: [512, 128, 16], spacing: [2, 2, 2] },
    ],
    fetchChunk: async () => new Uint8Array(),
  }
  const radiusOf = (mgr: NVChunkedVolume): number | Vec3f =>
    (mgr as unknown as { currentRadius(): number | Vec3f }).currentRadius()

  test('2D slice view derives a per-axis radius (half-extents over zoom)', () => {
    const host = makeHost(async () => {}, {
      sliceType: SLICE_TYPE.MULTIPLANAR,
      pan2Dxyzmm: [0, 0, 0, 2],
    })
    const mgr = new NVChunkedVolume(host, thinSource, { radius: 'auto' })
    // sqrt(3) * common/(2*zoom) per axis: the ellipsoid circumscribing the
    // volume's own aspect, not the single half-diagonal (~264 here) that
    // over-covers z 8x while giving x no more than the diagonal ball.
    const r = radiusOf(mgr) as Vec3f
    expect(r[0]).toBeCloseTo(256 * Math.sqrt(3), 6)
    expect(r[1]).toBeCloseTo(64 * Math.sqrt(3), 6)
    expect(r[2]).toBeCloseTo(8 * Math.sqrt(3), 6)
  })

  test("2D 'auto' on a cube is the old half-diagonal on every axis", () => {
    const cube: ChunkedVolumeSource = {
      ...thinSource,
      levels: [
        { level: 0, shape: [256, 256, 256], spacing: [1, 1, 1] },
        { level: 1, shape: [128, 128, 128], spacing: [2, 2, 2] },
      ],
    }
    const host = makeHost(async () => {}, {
      sliceType: SLICE_TYPE.MULTIPLANAR,
      pan2Dxyzmm: [0, 0, 0, 1],
    })
    const r = radiusOf(new NVChunkedVolume(host, cube, { radius: 'auto' }))
    const halfDiagonal = Math.hypot(256, 256, 256) / 2
    for (const axis of r as Vec3f) expect(axis).toBeCloseTo(halfDiagonal, 6)
  })

  test("a fixed-focus 'slices' plan follows the crosshair's planes", async () => {
    const listeners = new Map<string, Set<(e: Event) => void>>()
    const noop = () => {}
    let crosshair = [0, 0, 0]
    const host = makeHost(async () => {}, {
      sliceType: SLICE_TYPE.MULTIPLANAR,
      getCrosshairPos: () => crosshair,
      pan2Dxyzmm: [0, 0, 0, 1],
      addVolume: async () => {},
      drawScene: noop,
      _setBaseCoarseFloor: async () => {},
      addEventListener: (t: string, l: (e: Event) => void) => {
        const set = listeners.get(t) ?? new Set<(e: Event) => void>()
        set.add(l)
        listeners.set(t, set)
      },
      removeEventListener: (t: string, l: (e: Event) => void) => {
        listeners.get(t)?.delete(l)
      },
    })
    const mgr = new NVChunkedVolume(
      host,
      floorSource(mgrSource.levels).source,
      {
        budgetPlan: { placement: 'slices', focus: [0.5, 0.5, 0.5] },
        calMin: 0,
        calMax: 1,
      },
    )
    await mgr.init()
    await mgr.whenRefocusIdle()
    // The planes sit at the crosshair even when the focus is pinned.
    expect(listeners.get('locationChange')?.size ?? 0).toBe(1)
    let refocused = 0
    const refocus = mgr.refocus.bind(mgr)
    mgr.refocus = () => {
      refocused++
      return refocus()
    }
    const emitLocation = () => {
      for (const l of listeners.get('locationChange') ?? [])
        l(new CustomEvent('locationChange'))
    }
    crosshair = [1, 2, 3]
    emitLocation()
    expect(refocused).toBe(1)
    // A re-emitted location does not re-plan.
    emitLocation()
    expect(refocused).toBe(1)
    mgr.dispose()
    expect(listeners.get('locationChange')?.size ?? 0).toBe(0)
  })

  test("2D 'auto' re-plans on a zoom change, even with a pinned focus", async () => {
    // A pinned/'none' focus never subscribes locationChange, so nothing else
    // would ever pick up a zoom. The wheel and drag zooms write the model and
    // then emit the host 'change' event with property 'pan2Dxyzmm'; drive that.
    const listeners = new Map<string, Set<(e: Event) => void>>()
    const swaps: ChunkPlan[] = []
    const pan2Dxyzmm = [0, 0, 0, 1]
    const host = makeHost(
      async (_id, plan) => {
        swaps.push(plan)
      },
      {
        sliceType: SLICE_TYPE.MULTIPLANAR,
        pan2Dxyzmm,
        addVolume: async () => {},
        addEventListener: (t: string, l: (e: Event) => void) => {
          const set = listeners.get(t) ?? new Set<(e: Event) => void>()
          set.add(l)
          listeners.set(t, set)
        },
        removeEventListener: (t: string, l: (e: Event) => void) => {
          listeners.get(t)?.delete(l)
        },
      },
    )
    const emitChange = (property: string): void => {
      for (const l of listeners.get('change') ?? []) {
        l(new CustomEvent('change', { detail: { property, value: null } }))
      }
    }
    const mgr = new NVChunkedVolume(host, thinSource, {
      radius: 'auto',
      focus: 'none',
      debounceMs: 0,
      coarseFloor: false,
      calMin: 0,
      calMax: 1,
    })
    await mgr.init()
    expect(listeners.get('locationChange')?.size ?? 0).toBe(0)
    const initial = mgr.currentPlan
    const before = radiusOf(mgr) as Vec3f
    // A pan alone changes nothing the radius depends on: no re-plan.
    emitChange('pan2Dxyzmm')
    await mgr.whenRefocusIdle()
    expect(swaps).toHaveLength(0)
    // Zoom in 4x: the ellipsoid shrinks per axis and a new plan is swapped in.
    pan2Dxyzmm[3] = 4
    emitChange('pan2Dxyzmm')
    await mgr.whenRefocusIdle()
    expect(swaps).toHaveLength(1)
    expect(mgr.currentPlan).toBe(swaps[0])
    expect(mgr.currentPlan).not.toBe(initial)
    const after = radiusOf(mgr) as Vec3f
    for (let a = 0; a < 3; a++) expect(after[a]).toBeCloseTo(before[a] / 4, 6)
    // The same zoom again is not a change worth a plan.
    emitChange('pan2Dxyzmm')
    await mgr.whenRefocusIdle()
    expect(swaps).toHaveLength(1)
    mgr.dispose()
    expect(listeners.get('change')?.size ?? 0).toBe(0)
  })

  test('re-plans at 8 B/voxel when lighting turns on (#203)', async () => {
    const listeners = new Map<string, Set<(e: Event) => void>>()
    const swaps: ChunkPlan[] = []
    const lighting = {
      volumeIllumination: 0,
      volumeGradientOpacity: 0,
      volumeSilhouette: 0,
    }
    const host = makeHost(
      async (_id, plan) => {
        swaps.push(plan)
      },
      {
        ...lighting,
        addVolume: async () => {},
        addEventListener: (t: string, l: (e: Event) => void) => {
          const set = listeners.get(t) ?? new Set<(e: Event) => void>()
          set.add(l)
          listeners.set(t, set)
        },
        removeEventListener: (t: string, l: (e: Event) => void) => {
          listeners.get(t)?.delete(l)
        },
      },
    )
    const set = (property: keyof typeof lighting, value: number): void => {
      ;(host as unknown as typeof lighting)[property] = value
      for (const l of listeners.get('change') ?? []) {
        l(new CustomEvent('change', { detail: { property, value } }))
      }
    }
    const texVoxels = (plan: ChunkPlan): number =>
      plan.chunks.reduce(
        (sum, c) => sum + c.texDims[0] * c.texDims[1] * c.texDims[2],
        0,
      )
    const budget = 16 * 1024 * 1024
    const mgr = new NVChunkedVolume(host, mgrSource, {
      radius: 64,
      focus: 'none',
      budgetBytes: budget,
      cellEdge: 64,
      debounceMs: 0,
      coarseFloor: false,
      calMin: 0,
      calMax: 1,
    })
    await mgr.init()
    const unlit = mgr.currentPlan
    expect(texVoxels(unlit) * 4).toBeLessThanOrEqual(budget)
    expect(texVoxels(unlit) * 8).toBeGreaterThan(budget)
    // A lighting knob that leaves the volume unlit is not worth a plan.
    set('volumeIllumination', 0)
    await mgr.whenRefocusIdle()
    expect(swaps).toHaveLength(0)
    set('volumeSilhouette', 0.5)
    await mgr.whenRefocusIdle()
    expect(swaps).toHaveLength(1)
    expect(texVoxels(mgr.currentPlan) * 8).toBeLessThanOrEqual(budget)
    // Still lit: another knob does not re-plan.
    set('volumeIllumination', 1)
    await mgr.whenRefocusIdle()
    expect(swaps).toHaveLength(1)
    mgr.dispose()
    expect(listeners.get('change')?.size ?? 0).toBe(0)
  })

  test('render view and pinned shapes stay as before', () => {
    const render = new NVChunkedVolume(
      makeHost(async () => {}, { sliceType: SLICE_TYPE.RENDER }),
      thinSource,
      { radius: 'auto' },
    )
    expect(radiusOf(render)).toBe(128) // cellEdge default: scalar core
    const pinned = new NVChunkedVolume(
      makeHost(async () => {}),
      thinSource,
      { radius: [300, 40, 10] },
    )
    expect(radiusOf(pinned)).toEqual([300, 40, 10])
    const uniform = new NVChunkedVolume(
      makeHost(async () => {}),
      thinSource,
      { radius: 'volume' },
    )
    expect(uniform.budgetPlan.radius).toBe('volume')
    expect(radiusOf(uniform)).toBeCloseTo(Math.hypot(1024, 256, 32) / 2, 6)
  })

  test('a pinned per-axis radius is copied, so a later caller mutation changes nothing', () => {
    // Both routes in: the `radius` option and a plan object's `radius`.
    const asOption: Vec3f = [300, 40, 10]
    const inPlan: Vec3f = [200, 30, 5]
    const host = makeHost(async () => {})
    const a = new NVChunkedVolume(host, thinSource, { radius: asOption })
    const b = new NVChunkedVolume(host, thinSource, {
      budgetPlan: { radius: inPlan },
    })
    asOption[0] = 1
    inPlan[0] = 1
    expect(radiusOf(a)).toEqual([300, 40, 10])
    expect(a.budgetPlan.radius).toEqual([300, 40, 10])
    expect(radiusOf(b)).toEqual([200, 30, 5])
    expect(b.budgetPlan.radius).toEqual([200, 30, 5])
  })
})

// --- manager: refocus completion promise -----------------------------------

/**
 * Host stub whose swap blocks until the test releases it, recording every
 * plan it was asked to apply, so a test can pin down exactly WHEN a refocus
 * promise settles relative to the host swap.
 */
function makeGatedHost(): {
  host: NiiVue
  swaps: ChunkPlan[]
  release: () => void
} {
  const swaps: ChunkPlan[] = []
  const releases: Array<() => void> = []
  const host = makeHost(
    (_id, plan) =>
      new Promise<void>((resolve) => {
        swaps.push(plan)
        releases.push(resolve)
      }),
  )
  // dispose() drops the viewDestroyed listener; nothing here subscribes.
  Object.assign(host, {
    addEventListener: () => {},
    removeEventListener: () => {},
  })
  return {
    host,
    swaps,
    release: () => {
      for (const r of releases.splice(0)) r()
    },
  }
}

/** Track a promise's settlement without awaiting it. */
function settled(p: Promise<unknown>): () => boolean {
  let done = false
  p.then(
    () => {
      done = true
    },
    () => {
      done = true
    },
  )
  return () => done
}

const tick = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms))

/**
 * Poll `predicate` until it holds, or throw after `timeoutMs`. Waits on real
 * observable state (a swap recorded, a promise settled) instead of a fixed
 * delay, so assertions never race the debounce timer or the swap chain under
 * CI scheduler load.
 */
const waitFor = async (
  predicate: () => boolean,
  timeoutMs = 2000,
): Promise<void> => {
  const start = Date.now()
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('waitFor: predicate not satisfied within timeout')
    }
    await tick(1)
  }
}

// Short so the refocus tests do not wait out a real debounce; every wait on
// it is a waitFor on observable state or a negative check after tick().
const DEBOUNCE = 2

describe('NVChunkedVolume refocus promise', () => {
  test('setFocus resolves only after the host swap has applied', async () => {
    const { host, swaps, release } = makeGatedHost()
    const mgr = new NVChunkedVolume(host, mgrSource, {
      radius: 16,
      debounceMs: DEBOUNCE,
    })
    const before = mgr.currentPlan
    const done = settled(mgr.setFocus([0.2, 0.2, 0.2]))

    // Timer fired, swap requested, but the host has not applied it yet.
    await waitFor(() => swaps.length === 1)
    expect(done()).toBe(false)

    release()
    await waitFor(() => done())
    expect(mgr.currentPlan).not.toBe(before)
    expect(swaps[0]).toBe(mgr.currentPlan)
    expect(mgr.focus).toEqual([0.2, 0.2, 0.2])
  })

  test('two rapid setFocus calls coalesce: both resolve, the host sees one swap of the newest plan', async () => {
    const { host, swaps, release } = makeGatedHost()
    const mgr = new NVChunkedVolume(host, mgrSource, {
      radius: 16,
      debounceMs: DEBOUNCE,
    })
    const first = mgr.setFocus([0.2, 0.2, 0.2])
    const second = mgr.setFocus([0.8, 0.8, 0.8])
    const firstDone = settled(first)
    const secondDone = settled(second)

    await waitFor(() => swaps.length === 1)
    expect(firstDone()).toBe(false)
    expect(secondDone()).toBe(false)

    release()
    await Promise.all([first, second])
    // The superseded request settles with the swap that absorbed it.
    expect(swaps).toHaveLength(1)
    expect(swaps[0]).toBe(mgr.currentPlan)
    expect(mgr.focus).toEqual([0.8, 0.8, 0.8])
  })

  test('a superseded request does not resolve before the superseding plan is on the host', async () => {
    // Per-swap gating that records each plan at APPLICATION time (its release),
    // so the test can apply an OLDER swap on its own and prove the superseded
    // promise stays unsettled until the swap that absorbed it has applied.
    // This is the #153 hazard spelled out: "a promise that resolves after a
    // superseded refocus would be worse than no promise".
    const applied: ChunkPlan[] = []
    const gates: Array<{ plan: ChunkPlan; resolve: () => void }> = []
    const host = makeHost(
      (_id, plan) =>
        new Promise<void>((resolve) => {
          gates.push({
            plan,
            resolve: () => {
              applied.push(plan)
              resolve()
            },
          })
        }),
    )
    const mgr = new NVChunkedVolume(host, mgrSource, {
      radius: 16,
      debounceMs: DEBOUNCE,
    })
    // An older refocus whose swap the host is still holding.
    const older = mgr.setFocus([0.1, 0.1, 0.1])
    await waitFor(() => gates.length === 1)

    // A superseded/superseding pair arrives while that older swap is in
    // flight. Both share ONE deferred: the superseded request is absorbed by
    // the newer one, and only the newest focus is ever planned.
    const superseded = mgr.setFocus([0.4, 0.4, 0.4])
    const superseding = mgr.setFocus([0.9, 0.9, 0.9])
    expect(superseding).toBe(superseded)
    const supersededDone = settled(superseded)
    await tick(DEBOUNCE * 4)
    // The coalesced swap is queued behind the older one, not yet with the host.
    expect(gates).toHaveLength(1)
    expect(supersededDone()).toBe(false)

    // Apply ONLY the older swap. The plan that absorbed the superseded request
    // is not on the host yet, so its promise must not settle off this older
    // swap.
    gates[0].resolve()
    await older
    await tick()
    expect(supersededDone()).toBe(false)

    // The coalesced swap (built for the NEWEST focus) is now with the host.
    await waitFor(() => gates.length === 2)
    gates[1].resolve()
    await superseded
    // It settled only once the newest plan applied, and that plan applied last.
    expect(applied).toHaveLength(2)
    expect(applied[applied.length - 1]).toBe(mgr.currentPlan)
    expect(gates[1].plan).toBe(mgr.currentPlan)
    expect(mgr.focus).toEqual([0.9, 0.9, 0.9])
  })

  test('a request made while a swap is in flight queues a second swap, in order', async () => {
    const { host, swaps, release } = makeGatedHost()
    const mgr = new NVChunkedVolume(host, mgrSource, {
      radius: 16,
      debounceMs: DEBOUNCE,
    })
    const first = mgr.setFocus([0.2, 0.2, 0.2])
    await waitFor(() => swaps.length === 1)
    // Now in flight (host holding the first swap); a new request debounces
    // separately and must not be absorbed by the swap already in progress.
    const second = mgr.setFocus([0.8, 0.8, 0.8])
    const secondDone = settled(second)
    await tick(DEBOUNCE * 4)
    expect(swaps).toHaveLength(1) // serialized behind the first
    release()
    await first
    expect(secondDone()).toBe(false)
    await waitFor(() => swaps.length === 2)
    release()
    await second
    expect(swaps[1]).toBe(mgr.currentPlan)
  })

  test("a 'slices' re-plan onto the bricks in flight waits for their swap", async () => {
    const { host, swaps, release } = makeGatedHost()
    const mgr = new NVChunkedVolume(host, mgrSource, {
      budgetPlan: { placement: 'slices', focus: [0.5, 0.5, 0.5] },
      radius: 16,
      debounceMs: DEBOUNCE,
    })
    void mgr.refocus()
    await waitFor(() => swaps.length === 1)
    const repeat = settled(mgr.refocus())
    await tick(DEBOUNCE * 4)
    expect(swaps).toHaveLength(1)
    expect(repeat()).toBe(false)
    release()
    await waitFor(() => repeat())
  })

  test('a failed host swap still resolves the request (logged, not rejected)', async () => {
    const host = makeHost(async () => {
      throw new Error('swap exploded')
    })
    const mgr = new NVChunkedVolume(host, mgrSource, {
      radius: 16,
      debounceMs: DEBOUNCE,
    })
    await expect(mgr.setFocus([0.2, 0.2, 0.2])).resolves.toBeUndefined()
    // The queue is intact: a later request still applies.
    await expect(mgr.setBudget(1024)).resolves.toBeUndefined()
  })

  test('raiseHaloTo resolves immediately when it is a no-op', async () => {
    const { host, swaps } = makeGatedHost()
    const mgr = new NVChunkedVolume(host, mgrSource, {
      radius: 16,
      debounceMs: DEBOUNCE,
    })
    await mgr.raiseHaloTo(1) // default halo is already 1
    expect(swaps).toHaveLength(0)
  })

  test('whenRefocusIdle waits for a pending refocus and its in-flight swap', async () => {
    const { host, swaps, release } = makeGatedHost()
    const mgr = new NVChunkedVolume(host, mgrSource, {
      radius: 16,
      debounceMs: DEBOUNCE,
    })
    void mgr.setFocus([0.2, 0.2, 0.2])
    const barrier = settled(mgr.whenRefocusIdle())
    // Pending (timer not fired): not settled.
    expect(barrier()).toBe(false)
    await waitFor(() => swaps.length === 1)
    // In flight (host holding the swap): still not settled.
    expect(barrier()).toBe(false)
    release()
    await waitFor(() => barrier())
    // Idle again: a fresh barrier is immediate.
    const again = settled(mgr.whenRefocusIdle())
    await waitFor(() => again())
  })

  test('dispose() settles whenRefocusIdle and a queued setFocus behind a swap the host never completes', async () => {
    // The host takes the swap and simply never settles it (a torn-down
    // renderer). Everything chained on the swap queue would hang forever
    // without dispose racing it: the first request's own promise, a second
    // request queued behind it, and the whenRefocusIdle barrier.
    const { host, swaps } = makeGatedHost() // release() is never called
    const mgr = new NVChunkedVolume(host, mgrSource, {
      radius: 16,
      debounceMs: DEBOUNCE,
    })
    const first = mgr.setFocus([0.2, 0.2, 0.2])
    await waitFor(() => swaps.length === 1) // in flight, hung
    const second = mgr.setFocus([0.8, 0.8, 0.8])
    await tick(DEBOUNCE * 4) // second's doRefocus is now queued behind the hang
    const firstDone = settled(first)
    const secondDone = settled(second)
    const barrierDone = settled(mgr.whenRefocusIdle())
    await tick()
    expect(firstDone()).toBe(false)
    expect(secondDone()).toBe(false)
    expect(barrierDone()).toBe(false)

    mgr.dispose()
    await waitFor(() => firstDone() && secondDone() && barrierDone())
    // A barrier requested after dispose is immediate too.
    await mgr.whenRefocusIdle()
  })

  test('a swap released after dispose does not write the render pivot', async () => {
    const { host, swaps, release } = makeGatedHost()
    const pivots: Array<vec3 | null> = []
    Object.defineProperty(host, 'renderPivotMM', {
      set: (v: vec3 | null) => {
        pivots.push(v)
      },
    })
    const mgr = new NVChunkedVolume(host, mgrSource, {
      radius: 16,
      debounceMs: DEBOUNCE,
      renderCentering: 'pivot',
    })
    // Control: a swap the host completes normally does centre the pivot.
    const first = mgr.setFocus([0.2, 0.2, 0.2])
    await waitFor(() => swaps.length === 1)
    release()
    await first
    expect(pivots).toHaveLength(1)

    const second = mgr.setFocus([0.8, 0.8, 0.8])
    await waitFor(() => swaps.length === 2) // in flight with the host
    mgr.dispose()
    await second
    // The host settles the swap only now; the resumed callback must not touch
    // the pivot (the setter redraws) on a disposed manager.
    release()
    await tick()
    expect(pivots).toHaveLength(1)
  })

  test('dispose() settles a pending refocus; mutators after it touch nothing', async () => {
    const { host, swaps } = makeGatedHost()
    const mgr = new NVChunkedVolume(host, mgrSource, {
      radius: 16,
      debounceMs: 1000,
    })
    const plan = mgr.currentPlan
    const budgetBytes = mgr.budgetPlan.budgetBytes
    const halo = mgr.halo
    // Pending (timer not fired): dispose resolves it and the barrier.
    const pending = mgr.setFocus([0.2, 0.2, 0.2])
    const barrier = mgr.whenRefocusIdle()
    mgr.dispose()
    await pending
    await expect(barrier).resolves.toBeUndefined()
    const focus = mgr.focus

    await mgr.setFocus([0.9, 0.9, 0.9])
    await mgr.setMaxDetail(2)
    await mgr.setBudget(budgetBytes + 1)
    await mgr.setBudgetPlan('uniform')
    await mgr.raiseHaloTo(halo[0] + 3)

    expect(mgr.focus).toEqual(focus)
    expect(mgr.currentPlan).toBe(plan)
    expect(mgr.budgetPlan.budgetBytes).toBe(budgetBytes)
    expect(mgr.halo).toEqual(halo)
    expect(swaps).toHaveLength(0)
  })
})

describe("NVChunkedVolume 'slices' refusal", () => {
  test('a pyramid with no level within floorMaxEdge is refused before any read, and a switch to it changes nothing', async () => {
    let reads = 0
    const source: ChunkedVolumeSource = {
      ...mgrSource,
      fetchChunk: async () => {
        reads++
        return new Uint8Array()
      },
    }
    const tooSmall = { placement: 'slices' as const, floorMaxEdge: 32 }
    const refuse = (options: object) => () =>
      new NVChunkedVolume(
        makeHost(async () => {}),
        source,
        options,
      )
    expect(refuse({ budgetPlan: tooSmall })).toThrow(
      "'slices' placement needs a pyramid level no larger than 32",
    )
    const swaps: ChunkPlan[] = []
    const mgr = new NVChunkedVolume(
      makeHost(async (_id, plan) => void swaps.push(plan)),
      source,
      { budgetPlan: 'focus', radius: 16 },
    )
    const before = mgr.budgetPlan
    await expect(mgr.setBudgetPlan(tooSmall)).rejects.toThrow('64 x 64 x 64')
    expect(mgr.budgetPlan).toEqual(before)
    expect(swaps).toHaveLength(0)
    expect(reads).toBe(0)
  })

  test('overlapping floor switches keep the floor and its plan a pair', async () => {
    const { source } = floorSource(mgrSource.levels)
    let failRead = -1
    const fetchChunk = source.fetchChunk
    source.fetchChunk = async (r) => {
      if (r.levelIndex === failRead) throw new Error('read failed')
      return fetchChunk(r)
    }
    const installs: Array<() => void> = []
    let failNext = false
    const noop = () => {}
    const mgr = new NVChunkedVolume(
      makeHost(async () => {}, {
        addEventListener: noop,
        removeEventListener: noop,
        drawScene: noop,
        _setBaseCoarseFloor: (_f: NVImage | null, onInstall?: () => void) =>
          new Promise<void>((resolve, reject) => {
            const fail = failNext
            failNext = false
            installs.push(() => {
              if (fail) return reject(new Error('install failed'))
              onInstall?.()
              resolve()
            })
          }),
      }),
      source,
      { budgetPlan: 'focus', radius: 16 },
    )
    const slices = (floorMaxEdge: number) => ({
      placement: 'slices' as const,
      floorMaxEdge,
      focus: [0.5, 0.5, 0.5] as Vec3f,
    })
    // Both pick the 128 level; the first install is held, then fails.
    failNext = true
    const first = mgr.setBudgetPlan(slices(128))
    while (installs.length === 0) await Bun.sleep(1)
    const second = mgr.setBudgetPlan(slices(200))
    installs[0]()
    await expect(first).rejects.toThrow('install failed')
    while (installs.length === 1) await Bun.sleep(1)
    installs[1]()
    await second
    expect(mgr.budgetPlan.floorMaxEdge).toBe(200)
    expect(mgr.floor?.dims).toEqual([128, 128, 128])
    // A superseded install that succeeds, then a newer switch whose floor read
    // fails: the installed 64 floor keeps its own plan.
    const third = mgr.setBudgetPlan(slices(64))
    while (installs.length === 2) await Bun.sleep(1)
    failRead = 1
    const fourth = mgr.setBudgetPlan(slices(128)).catch((e: Error) => e.message)
    installs[2]()
    await third
    expect(await fourth).toBe('read failed')
    expect(mgr.budgetPlan.floorMaxEdge).toBe(64)
    expect(mgr.floor?.dims).toEqual([64, 64, 64])
  })

  test('a swap policy and budget set during a floor switch outlive the switch', async () => {
    const { source } = floorSource(mgrSource.levels)
    let install: (() => void) | null = null
    const noop = () => {}
    const mgr = new NVChunkedVolume(
      makeHost(async () => {}, {
        addEventListener: noop,
        removeEventListener: noop,
        drawScene: noop,
        _setBaseCoarseFloor: (_f: NVImage | null, onInstall?: () => void) =>
          new Promise<void>((resolve) => {
            install = () => {
              onInstall?.()
              resolve()
            }
          }),
      }),
      source,
      { budgetPlan: 'focus', radius: 16 },
    )
    const before = mgr.swapPolicy
    const after = before === 'replace' ? 'keepUntilCovered' : 'replace'
    const switched = mgr.setBudgetPlan({
      placement: 'slices',
      focus: [0.5, 0.5, 0.5],
    })
    while (!install) await Bun.sleep(1)
    mgr.setSwapPolicy(after)
    const budget = 2 * mgr.budgetPlan.budgetBytes
    const budgeted = mgr.setBudget(budget)
    ;(install as () => void)()
    await switched
    await budgeted
    expect(mgr.budgetPlan.placement).toBe('slices')
    expect(mgr.swapPolicy).toBe(after)
    expect(mgr.budgetPlan.budgetBytes).toBe(budget)
  })

  test('setBudget re-picks the floor, and refuses one no floor fits', async () => {
    let installGate: Promise<void> = Promise.resolve()
    const { source } = floorSource([
      ...mgrSource.levels,
      { level: 3, shape: [32, 32, 32], spacing: [8, 8, 8] },
    ])
    const noop = () => {}
    const mgr = new NVChunkedVolume(
      makeHost(async () => {}, {
        addEventListener: noop,
        removeEventListener: noop,
        drawScene: noop,
        _setBaseCoarseFloor: async (
          _f: NVImage | null,
          onInstall?: () => void,
        ) => {
          await installGate
          onInstall?.()
        },
      }),
      source,
      { budgetPlan: 'focus', radius: 16, debounceMs: 0 },
    )
    await mgr.setBudgetPlan({
      placement: 'slices',
      floorMaxEdge: 64,
      focus: [0.5, 0.5, 0.5],
    })
    expect(mgr.floor?.dims).toEqual([64, 64, 64])
    // 64^3 floor: 2 MB; 32^3: 256 KB. An option set while the new floor
    // installs survives the budget's commit.
    let open = () => {}
    installGate = new Promise((r) => {
      open = r
    })
    const shrink = mgr.setBudget(800_000)
    await tick()
    const policy = mgr.swapPolicy === 'replace' ? 'keepUntilCovered' : 'replace'
    mgr.setSwapPolicy(policy)
    open()
    await shrink
    expect(mgr.floor?.dims).toEqual([32, 32, 32])
    expect(mgr.swapPolicy).toBe(policy)
    await expect(mgr.setBudget(100_000)).rejects.toThrow('fits the budget')
    expect(mgr.budgetPlan.budgetBytes).toBe(800_000)
    expect(mgr.floor?.dims).toEqual([32, 32, 32])
    // 0 is unbounded, as in the brick planner: the finest floor in the edge.
    await mgr.setBudget(0)
    expect(mgr.floor?.dims).toEqual([64, 64, 64])
  })
})

// --- manager: automatic coarse floor ---------------------------------------

/**
 * Host stub that records every floor install. `_setBaseCoarseFloor` is the only
 * host call `applyCoarseFloor` makes, so nothing else needs stubbing.
 */
function makeFloorHost(): {
  host: NiiVue
  installs: Array<NVImage | null>
} {
  const installs: Array<NVImage | null> = []
  const host = {
    _setBaseCoarseFloor: async (vol: NVImage | null) => {
      installs.push(vol)
    },
    _registerChunkedVolume: () => {},
    _unregisterChunkedVolume: () => {},
  } as unknown as NiiVue
  return { host, installs }
}

/** mgrSource with a recording fetchChunk that returns correctly-sized bytes. */
function floorSource(levels: ChunkedVolumeSource['levels']): {
  source: ChunkedVolumeSource
  fetches: ChunkedVolumeFetch[]
} {
  const fetches: ChunkedVolumeFetch[] = []
  const source: ChunkedVolumeSource = {
    datatypeCode: 4, // INT16 -> 2 bytes per voxel
    levels,
    fetchChunk: async (r) => {
      fetches.push(r)
      const n = r.texDims[0] * r.texDims[1] * r.texDims[2] * r.bytesPerVoxel
      return new Uint8Array(n)
    },
  }
  return { source, fetches }
}

describe('NVChunkedVolume coarse floor', () => {
  test('builds the floor from the coarsest level and installs it', async () => {
    const { host, installs } = makeFloorHost()
    const { source, fetches } = floorSource(mgrSource.levels)
    const mgr = new NVChunkedVolume(host, source, { radius: 16 })

    expect(await mgr.applyCoarseFloor()).toBe(true)
    // Whole coarsest level, in that level's own grid.
    expect(fetches).toHaveLength(1)
    expect(fetches[0].levelIndex).toBe(source.levels.length - 1)
    expect(fetches[0].texOrigin).toEqual([0, 0, 0])
    expect(fetches[0].texDims).toEqual([64, 64, 64])
    expect(fetches[0].bytesPerVoxel).toBe(2)

    expect(installs).toHaveLength(1)
    const floor = installs[0]
    expect(floor).not.toBeNull()
    // CPU voxels on the img:null streaming skeleton, reinterpreted as the
    // source datatype (INT16), and no chunkSource: the floor is not streamed.
    expect(floor?.img).toBeInstanceOf(Int16Array)
    expect(floor?.img?.length).toBe(64 * 64 * 64)
    expect(floor?.chunkSource).toBeUndefined()
    expect(floor?.dims?.slice(1, 4)).toEqual([64, 64, 64])
    // A repeat apply reuses the built floor instead of re-fetching.
    await mgr.applyCoarseFloor()
    expect(fetches).toHaveLength(1)
    expect(installs[1]).toBe(floor)
  })

  test('expands an RGB24 slices floor to opaque RGBA', async () => {
    const { host, installs } = makeFloorHost()
    const pixels = Uint8Array.of(0, 0, 0, 0, 255, 0)
    const mgr = new NVChunkedVolume(
      host,
      {
        datatypeCode: 128,
        levels: [{ level: 0, shape: [2, 1, 1], spacing: [1, 1, 1] }],
        fetchChunk: async () => pixels,
      },
      {
        budgetPlan: { placement: 'slices', focus: [0.5, 0.5, 0.5] },
        radius: 16,
      },
    )
    expect(await mgr.applyCoarseFloor()).toBe(true)
    // Expanded opaque, like the streamed RGB24 bricks.
    expect(installs[0]?.img).toEqual(
      Uint8Array.of(0, 0, 0, 255, 0, 255, 0, 255),
    )
    expect(mgr.volume.voxelValue?.(1, 0, 0)?.value).toBeCloseTo(0.587 * 255)
  })

  test('coarseFloor: false neither fetches nor touches the host floor', async () => {
    const { host, installs } = makeFloorHost()
    const { source, fetches } = floorSource(mgrSource.levels)
    const mgr = new NVChunkedVolume(host, source, {
      radius: 16,
      coarseFloor: false,
    })

    expect(await mgr.applyCoarseFloor()).toBe(false)
    expect(fetches).toHaveLength(0)
    // An app-supplied floor set via setBaseCoarseFloor must survive.
    expect(installs).toHaveLength(0)
  })

  test('an oversized coarsest level CLEARS the floor rather than leaving a stale one', async () => {
    const { host, installs } = makeFloorHost()
    // Coarsest level is 1024^3: past both the voxel and the edge cap.
    const { source, fetches } = floorSource([
      { level: 0, shape: [4096, 4096, 4096], spacing: [1, 1, 1] },
      { level: 1, shape: [1024, 1024, 1024], spacing: [4, 4, 4] },
    ])
    const mgr = new NVChunkedVolume(host, source, { radius: 16 })

    expect(await mgr.applyCoarseFloor()).toBe(false)
    expect(fetches).toHaveLength(0)
    expect(installs).toEqual([null])
  })

  test('a failed fetch degrades to no floor, not a thrown load', async () => {
    const { host, installs } = makeFloorHost()
    const source: ChunkedVolumeSource = {
      datatypeCode: 4,
      levels: mgrSource.levels,
      fetchChunk: async () => {
        throw new Error('coarse level 404')
      },
    }
    const mgr = new NVChunkedVolume(host, source, { radius: 16 })

    expect(await mgr.applyCoarseFloor()).toBe(false)
    expect(installs).toEqual([null])
  })
})

describe('budget plans', () => {
  // A pyramid deep enough that the budget pass has somewhere to coarsen TO.
  const pyramid: ChunkedVolumeSource = {
    datatypeCode: 4,
    levels: [512, 256, 128, 64, 32].map((n, i) => ({
      level: i,
      shape: [n, n, n] as Vec3i,
      spacing: [2 ** i, 2 ** i, 2 ** i] as Vec3f,
    })),
    fetchChunk: async () => new Uint8Array(),
  }

  /** Records locationChange subscribe/unsubscribe so leaks are assertable. */
  function makePlanHost(): { host: NiiVue; listeners: () => number } {
    let n = 0
    const host = {
      swapVolumeChunkPlan: async () => {},
      _registerChunkedVolume: () => {},
      _unregisterChunkedVolume: () => {},
      addVolume: async () => {},
      sliceType: SLICE_TYPE.MULTIPLANAR,
      pan2Dxyzmm: [0, 0, 0, 1],
      getCrosshairPos: () => [0, 0, 0],
      addEventListener: (t: string) => {
        if (t === 'locationChange') n++
      },
      removeEventListener: (t: string) => {
        if (t === 'locationChange') n--
      },
    } as unknown as NiiVue
    return { host, listeners: () => n }
  }

  const levelsOf = (mgr: NVChunkedVolume): number[] => [
    ...new Set(mgr.currentPlan.chunks.map((c) => c.sourceLevel ?? 0)),
  ]

  test("'uniform' plans one level everywhere; an 8x smaller budget steps it by 1", () => {
    const at = (budgetBytes: number): number[] => {
      const mgr = new NVChunkedVolume(makePlanHost().host, pyramid, {
        budgetPlan: 'uniform',
        coarseFloor: false,
        cellEdge: 64,
        // High enough that BYTES are the only lever under test.
        maxBricks: 100000,
        budgetBytes,
      })
      return levelsOf(mgr)
    }
    const wide = at(160 * 1024 * 1024)
    expect(wide).toHaveLength(1)
    const tight = at(20 * 1024 * 1024)
    expect(tight).toHaveLength(1)
    // One eighth the bytes is one octree step: each level is 8x fewer voxels.
    expect(tight[0]).toBe(wide[0] + 1)
  })

  test("'focus' on the same source is genuinely mixed-resolution", () => {
    const mgr = new NVChunkedVolume(makePlanHost().host, pyramid, {
      budgetPlan: 'focus',
      coarseFloor: false,
      cellEdge: 64,
      radius: 64,
      budgetBytes: 512 * 1024 * 1024,
    })
    expect(levelsOf(mgr).length).toBeGreaterThan(1)
  })

  test('an individual option still wins over the named plan', () => {
    const mgr = new NVChunkedVolume(makePlanHost().host, pyramid, {
      budgetPlan: 'uniform',
      coarseFloor: false,
      focus: 'crosshair',
    })
    expect(mgr.budgetPlan.focus).toBe('crosshair')
    // Untouched by the override, so still the preset's.
    expect(mgr.budgetPlan.radius).toBe('volume')
  })

  test('focus -> uniform -> focus leaks no crosshair subscription', async () => {
    const { host, listeners } = makePlanHost()
    const mgr = new NVChunkedVolume(host, pyramid, {
      budgetPlan: 'focus',
      coarseFloor: false,
    })
    await mgr.init()
    expect(listeners()).toBe(1)

    mgr.setBudgetPlan('uniform')
    expect(mgr.budgetPlan.focus).toBe('none')
    expect(listeners()).toBe(0)
    // Idempotent: re-selecting the same plan must not unsubscribe twice.
    mgr.setBudgetPlan('uniform')
    expect(listeners()).toBe(0)

    mgr.setBudgetPlan('focus')
    expect(listeners()).toBe(1)
    mgr.dispose()
    expect(listeners()).toBe(0)
    // A switch after teardown must not resubscribe a disposed manager.
    mgr.setBudgetPlan('focus')
    expect(listeners()).toBe(0)
  })

  test('a plan switch keeps a max-detail cap set in between', async () => {
    const mgr = new NVChunkedVolume(makePlanHost().host, pyramid, {
      budgetPlan: 'focus',
      coarseFloor: false,
      cellEdge: 64,
    })
    mgr.setMaxDetail(2)
    await mgr.setBudgetPlan('uniform')
    expect(Math.min(...levelsOf(mgr))).toBeGreaterThanOrEqual(2)
  })
})

// --- automatic display window ---------------------------------------------

/**
 * A streamed volume is built before any voxel has been read, so its window can
 * only be a placeholder until data arrives. These cover the derivation that
 * replaces it, and the caller override that suppresses it.
 */
describe('NVChunkedVolume automatic display window', () => {
  const COARSE = 32

  /** uint8 pyramid whose coarsest level reads back as a 0..200 ramp + outliers. */
  const rampSource = (): ChunkedVolumeSource => ({
    datatypeCode: 2, // DT_UINT8
    levels: [
      { level: 0, shape: [128, 128, 128], spacing: [1, 1, 1] },
      { level: 1, shape: [COARSE, COARSE, COARSE], spacing: [4, 4, 4] },
    ],
    fetchChunk: async (r: { texDims: Vec3i }) => {
      const n = r.texDims[0] * r.texDims[1] * r.texDims[2]
      const out = new Uint8Array(n)
      for (let i = 0; i < n; i++) out[i] = Math.floor((i / n) * 200)
      for (let i = Math.max(0, n - 8); i < n; i++) out[i] = 255
      return out
    },
  })

  /**
   * The stub mirrors ONE controller behaviour that matters here: `addVolume`
   * stores a SHALLOW COPY (`NVModel.prepareVolume`), so what the scene renders
   * is a different object from the handle's `volume`. Without that, a window
   * written only to the handle looks correct in a test and is invisible on
   * screen.
   */
  function makeWindowHost(): {
    host: NiiVue
    updateGLCalls: () => number
    sceneVolume: () => NVImage | undefined
  } {
    let updateGL = 0
    const volumes: NVImage[] = []
    const host = {
      volumes,
      addVolume: async (vol: NVImage) => {
        volumes.push({ ...vol })
      },
      addEventListener: () => {},
      removeEventListener: () => {},
      _setBaseCoarseFloor: async () => {},
      _updateGLChanged: async () => {
        updateGL++
      },
      swapVolumeChunkPlan: async () => {},
      _registerChunkedVolume: () => {},
      _unregisterChunkedVolume: () => {},
      isDestroyed: false,
    } as unknown as NiiVue
    return {
      host,
      updateGLCalls: () => updateGL,
      sceneVolume: () => volumes[0],
    }
  }

  test('derives the window from the coarse floor instead of the 0..1 placeholder', async () => {
    const { host, updateGLCalls, sceneVolume } = makeWindowHost()
    const mgr = new NVChunkedVolume(host, rampSource(), { radius: 16 })
    // The placeholder every streamed volume starts on.
    expect(mgr.volume.calMin).toBe(0)
    expect(mgr.volume.calMax).toBe(1)

    await mgr.init()

    expect(mgr.volume.calMax).toBeGreaterThan(1)
    expect(mgr.volume.calMax).toBeGreaterThan(mgr.volume.calMin)
    // Contrast dragging scales by this range; on the placeholder it was 1.
    expect(mgr.volume.robustMin).toBe(mgr.volume.calMin)
    expect(mgr.volume.robustMax).toBe(mgr.volume.calMax)
    expect(mgr.volume.globalMax).toBe(255)
    // The outliers sit above the robust high, which is the point of a window.
    expect(mgr.volume.calMax).toBeLessThan(mgr.volume.globalMax as number)
    // The scene renders a shallow copy made before the window was derived; the
    // window is only real if it landed there too.
    expect(sceneVolume()?.calMin).toBe(mgr.volume.calMin)
    expect(sceneVolume()?.calMax).toBe(mgr.volume.calMax)
    expect(sceneVolume()?.robustMax).toBe(mgr.volume.calMax)
    // The new window has to reach the GPU, not just the model.
    expect(updateGLCalls()).toBe(1)
  })

  test('a caller-supplied window is left alone', async () => {
    const { host, updateGLCalls } = makeWindowHost()
    const mgr = new NVChunkedVolume(host, rampSource(), {
      radius: 16,
      calMin: 12,
      calMax: 34,
    })
    await mgr.init()
    expect(mgr.volume.calMin).toBe(12)
    expect(mgr.volume.calMax).toBe(34)
    expect(updateGLCalls()).toBe(0)
  })

  test('a single given bound is kept while the other is sampled', async () => {
    const { host } = makeWindowHost()
    const mgr = new NVChunkedVolume(host, rampSource(), {
      radius: 16,
      calMax: 90,
    })
    await mgr.init()
    expect(mgr.volume.calMax).toBe(90)
    // calMin came from the sample, not the 0 placeholder (the ramp's 2% is > 0).
    expect(mgr.volume.calMin).toBe(mgr.volume.robustMin)
    expect(mgr.volume.calMin).toBeGreaterThan(0)
  })

  test('a CT colormap sets the window but the data range is still sampled', async () => {
    const { host, sceneVolume } = makeWindowHost()
    const mgr = new NVChunkedVolume(host, rampSource(), {
      radius: 16,
      colormap: 'ct_kidneys',
    })
    await mgr.init()
    // The display window is the colormap's Hounsfield window...
    expect(mgr.volume.calMin).toBe(114)
    expect(mgr.volume.calMax).toBe(302)
    // ...but a NaN reset and contrast drag need the data's own range, not the
    // window seeded into robust/global at construction.
    expect(mgr.volume.robustMax).toBeLessThan(255)
    expect(mgr.volume.robustMax).not.toBe(302)
    expect(mgr.volume.globalMax).toBe(255)
    expect(sceneVolume()?.robustMax).toBe(mgr.volume.robustMax)
  })

  test('a window set while the floor streams in is not overwritten', async () => {
    const { host, sceneVolume } = makeWindowHost()
    const installed: { floor: NVImage | null } = { floor: null }
    ;(host as unknown as { _setBaseCoarseFloor: unknown })._setBaseCoarseFloor =
      async (f: NVImage | null) => {
        installed.floor = f
      }
    const mgr = new NVChunkedVolume(host, rampSource(), {
      radius: 16,
      colormap: 'ct_kidneys',
    })
    const pending = mgr.init()
    // init() has added the volume; the floor fetch has not landed yet.
    const scene = sceneVolume()
    if (!scene) throw new Error('volume not added')
    scene.calMin = 0
    scene.calMax = 50
    await pending
    expect(scene.calMin).toBe(0)
    expect(scene.calMax).toBe(50)
    // The floor bakes its window into its texture, and the handle shares the
    // scene's hdr (saved documents and exports read hdr.cal_*).
    expect([installed.floor?.calMin, installed.floor?.calMax]).toEqual([0, 50])
    expect([mgr.volume.calMin, mgr.volume.calMax]).toEqual([0, 50])
    expect([scene.hdr.cal_min, scene.hdr.cal_max]).toEqual([0, 50])
    // The data range still arrives for reset and contrast drag.
    expect(scene.globalMax).toBe(255)
    expect(scene.robustMax).toBe(mgr.volume.robustMax)
  })

  test('falls back to a bounded probe when there is no coarse floor', async () => {
    const { host } = makeWindowHost()
    const mgr = new NVChunkedVolume(host, rampSource(), {
      radius: 16,
      coarseFloor: false,
    })
    await mgr.init()
    expect(mgr.volume.calMax).toBeGreaterThan(1)
    expect(mgr.volume.calMax).toBeGreaterThan(mgr.volume.calMin)
  })

  test('keeps the placeholder when every sampled voxel is identical', async () => {
    const { host } = makeWindowHost()
    const flat: ChunkedVolumeSource = {
      ...rampSource(),
      fetchChunk: async (r: { texDims: Vec3i }) =>
        new Uint8Array(r.texDims[0] * r.texDims[1] * r.texDims[2]).fill(7),
    }
    const mgr = new NVChunkedVolume(host, flat, { radius: 16 })
    await mgr.init()
    expect(mgr.volume.calMin).toBe(0)
    expect(mgr.volume.calMax).toBe(1)
  })
})

describe('NVChunkedVolume focusBounds', () => {
  const boundsOf = (mgr: NVChunkedVolume): MultiLodBounds[] =>
    (mgr as unknown as { focusBounds: MultiLodBounds[] }).focusBounds
  const intersects = (c: VolumeChunkDesc, b: MultiLodBounds): boolean => {
    for (let a = 0; a < 3; a++) {
      const lo = c.voxelOrigin[a]
      if (lo >= b.max[a] || lo + c.voxelDims[a] <= b.min[a]) return false
    }
    return true
  }
  const levelsTouching = (plan: ChunkPlan, b: MultiLodBounds): Set<number> =>
    new Set(
      plan.chunks
        .filter((c) => intersects(c, b))
        .map((c) => c.sourceLevel ?? 0),
    )
  // The reservations fixture from chunking.test.ts, through the manager: a
  // 512-cube pyramid, 32-voxel cells, a one-voxel-thick slab away from the
  // focus that the plain octree leaves mixed and a reservation makes uniform.
  const source: ChunkedVolumeSource = {
    datatypeCode: 4,
    levels: [
      { level: 0, shape: [512, 512, 512], spacing: [1, 1, 1] },
      { level: 1, shape: [256, 256, 256], spacing: [2, 2, 2] },
      { level: 2, shape: [128, 128, 128], spacing: [4, 4, 4] },
      { level: 3, shape: [64, 64, 64], spacing: [8, 8, 8] },
    ],
    fetchChunk: async () => new Uint8Array(),
  }
  // Budget off (0 disables both caps): the fixture's mixed slab only exists
  // in the unbudgeted octree; the 240-brick default coarsens it uniformly.
  const opts = {
    radius: 16,
    cellEdge: 32,
    focus: [0.5, 0.5, 0.5] as Vec3f,
    budgetBytes: 0,
    maxBricks: 0,
  }
  const slab: MultiLodBounds = { min: [0, 0, 100], max: [512, 512, 101] }

  test('setFocus replaces, keeps, or clears the bounds by its second argument', async () => {
    const host = makeHost(async () => {})
    const mgr = new NVChunkedVolume(host, source, { ...opts, debounceMs: 0 })
    expect(boundsOf(mgr)).toEqual([])
    expect(levelsTouching(mgr.currentPlan, slab).size).toBeGreaterThan(1)

    const passed: MultiLodBounds = {
      min: [slab.min[0], slab.min[1], slab.min[2]],
      max: [slab.max[0], slab.max[1], slab.max[2]],
    }
    await mgr.setFocus([0.5, 0.5, 0.5], [passed])
    expect(boundsOf(mgr)).toEqual([slab])
    expect(boundsOf(mgr)[0]).not.toBe(passed)
    expect(levelsTouching(mgr.currentPlan, slab).size).toBe(1)

    // Omitted: the stored bounds stay in force across a focus move.
    await mgr.setFocus([0.4, 0.4, 0.4])
    expect(boundsOf(mgr)).toEqual([slab])
    expect(levelsTouching(mgr.currentPlan, slab).size).toBe(1)

    // Empty array: cleared, and the plan goes back to the plain octree.
    await mgr.setFocus([0.5, 0.5, 0.5], [])
    expect(boundsOf(mgr)).toEqual([])
    expect(levelsTouching(mgr.currentPlan, slab).size).toBeGreaterThan(1)
  })
})

// Non-flat voxels, so the floor resolves the window and init reaches the
// trailing _updateGLChanged after the floor is installed.
const rampSource = (): ChunkedVolumeSource => ({
  datatypeCode: 4,
  levels: mgrSource.levels,
  fetchChunk: async (r) => {
    const n = r.texDims[0] * r.texDims[1] * r.texDims[2] * r.bytesPerVoxel
    return Uint8Array.from({ length: n }, (_, i) => i % 251)
  },
})

describe('NVChunkedVolume failed init', () => {
  test('a throw after addVolume removes the volume, releases listeners and rethrows', async () => {
    const volumes: NVImage[] = []
    const listeners = new Map<string, number>()
    const count = (type: string, delta: number): void => {
      listeners.set(type, (listeners.get(type) ?? 0) + delta)
    }
    let registered = 0
    const host = {
      swapVolumeChunkPlan: async () => {},
      _registerChunkedVolume: () => registered++,
      _unregisterChunkedVolume: () => registered--,
      volumes,
      addVolume: async (v: NVImage) => {
        // The scene holds a shallow copy, as NVModel.prepareVolume does.
        volumes.push({ ...v })
      },
      removeVolume: async (i: number) => {
        volumes.splice(i, 1)
      },
      _setBaseCoarseFloor: async () => {
        throw new Error('out of memory')
      },
      sliceType: SLICE_TYPE.MULTIPLANAR,
      pan2Dxyzmm: [0, 0, 0, 1],
      getCrosshairPos: () => [0.5, 0.5, 0.5],
      addEventListener: (type: string) => count(type, 1),
      removeEventListener: (type: string) => count(type, -1),
    } as unknown as NiiVue
    const { source } = floorSource(mgrSource.levels)
    const mgr = new NVChunkedVolume(host, source, {
      focus: 'crosshair',
      radius: 'auto',
    })

    await expect(mgr.init()).rejects.toThrow('out of memory')
    expect(volumes).toHaveLength(0)
    expect(registered).toBe(0)
    expect(listeners.size).toBeGreaterThan(0)
    for (const [type, n] of listeners) expect([type, n]).toEqual([type, 0])
  })

  const floorFailHost = (
    prior: NVImage | null,
    failSetter: boolean,
  ): { host: NiiVue; volumes: NVImage[]; floors: (NVImage | null)[] } => {
    const volumes: NVImage[] = []
    const floors: (NVImage | null)[] = []
    const host = {
      _baseCoarseFloor: prior,
      _baseCoarseFloorSets: 0,
      swapVolumeChunkPlan: async () => {},
      _registerChunkedVolume: () => {},
      _unregisterChunkedVolume: () => {},
      volumes,
      addVolume: async (v: NVImage) => {
        volumes.push({ ...v })
      },
      removeVolume: async (i: number) => {
        volumes.splice(i, 1)
      },
      // Like NiiVue: records the floor once it reaches the view, then can
      // still throw (drawScene).
      async _setBaseCoarseFloor(
        this: {
          _baseCoarseFloor: NVImage | null
          _baseCoarseFloorSets: number
        },
        f: NVImage | null,
        onInstall?: (set: number, replaced: NVImage | null) => void,
      ) {
        floors.push(f)
        this._baseCoarseFloorSets++
        onInstall?.(this._baseCoarseFloorSets, this._baseCoarseFloor)
        this._baseCoarseFloor = f
        if (failSetter && floors.length === 1) throw new Error('draw failed')
      },
      async setBaseCoarseFloor(
        this: { _setBaseCoarseFloor: (f: NVImage | null) => Promise<void> },
        f: NVImage | null,
      ) {
        await this._setBaseCoarseFloor(f)
      },
      _updateGLChanged: async () => {
        throw new Error('out of memory')
      },
      sliceType: SLICE_TYPE.MULTIPLANAR,
      pan2Dxyzmm: [0, 0, 0, 1],
      getCrosshairPos: () => [0.5, 0.5, 0.5],
      addEventListener: () => {},
      removeEventListener: () => {},
    } as unknown as NiiVue
    return { host, volumes, floors }
  }

  test('a failed additive init puts back the floor it replaced', async () => {
    const prior = { id: 'old floor', floorOwner: {} } as unknown as NVImage
    const { host, volumes, floors } = floorFailHost(prior, false)
    const mgr = new NVChunkedVolume(host, rampSource(), {
      focus: 'crosshair',
      radius: 'auto',
    })
    await expect(mgr.init()).rejects.toThrow('out of memory')
    expect(volumes).toHaveLength(0)
    expect(floors[0]).not.toBe(prior)
    expect(floors.at(-1)).toBe(prior)
    expect(host._baseCoarseFloor).toBe(prior)
  })

  test('a floor setter that installs then throws is still undone', async () => {
    const { host, floors } = floorFailHost(null, true)
    const mgr = new NVChunkedVolume(host, rampSource(), {
      focus: 'crosshair',
      radius: 'auto',
    })
    await expect(mgr.init()).rejects.toThrow('draw failed')
    expect(floors).toHaveLength(2)
    expect(floors.at(-1)).toBeNull()
  })

  test("a failed init leaves a newer load's floor alone", async () => {
    const { host, floors } = floorFailHost(null, false)
    const newer = { id: 'newer floor' } as unknown as NVImage
    // A second load installs its floor while this one is still settling.
    host._updateGLChanged = async () => {
      await host.setBaseCoarseFloor(newer)
      throw new Error('out of memory')
    }
    const mgr = new NVChunkedVolume(host, rampSource(), {
      focus: 'crosshair',
      radius: 'auto',
    })
    await expect(mgr.init()).rejects.toThrow('out of memory')
    expect(floors).toHaveLength(2)
    expect(host._baseCoarseFloor).toBe(newer)
  })

  test("a failed init leaves a newer caller's clear alone", async () => {
    const prior = { id: 'old floor', floorOwner: {} } as unknown as NVImage
    const { host, floors } = floorFailHost(prior, false)
    // A newer caller clears the floor while this init is still settling.
    host._updateGLChanged = async () => {
      await host.setBaseCoarseFloor(null)
      throw new Error('out of memory')
    }
    let fetches = 0
    const source = rampSource()
    const fetchChunk = source.fetchChunk
    // The coarse floor cannot be built, so this init also installs null.
    source.fetchChunk = async (r) => {
      if (++fetches === 1) throw new Error('floor fetch failed')
      return fetchChunk(r)
    }
    const mgr = new NVChunkedVolume(host, source, {
      focus: 'crosshair',
      radius: 'auto',
    })
    await expect(mgr.init()).rejects.toThrow('out of memory')
    expect(floors).toEqual([null, null])
    expect(host._baseCoarseFloor).toBeNull()
  })
})

test('a request for a region whose sole reader aborted fetches it again', async () => {
  const source = {
    levels: [{ level: 0, shape: [2, 2, 2], spacing: [1, 1, 1] }],
    datatypeCode: 2,
    fetchChunk: async ({ signal }: { signal?: AbortSignal }) => {
      await new Promise((r) => setImmediate(r))
      signal?.throwIfAborted()
      return new Uint8Array([7])
    },
  } as unknown as ChunkedVolumeSource
  const read = createSourceRegionReader(source, {
    maxConcurrentLoads: 4,
    retryAttempts: 1,
  })
  const req = {
    levelIndex: 0,
    texOrigin: [0, 0, 0] as Vec3i,
    texDims: [1, 1, 1] as Vec3i,
    bytesPerVoxel: 1,
    frame: 0,
  }
  const ac = new AbortController()
  const first = read({ ...req, signal: ac.signal })
  ac.abort()
  const second = read(req)
  await expect(first).rejects.toBeDefined()
  expect([...new Uint8Array((await second) as Uint8Array)]).toEqual([7])
})

test('a caller that aborts a shared region read rejects; the other still gets it', async () => {
  let release: () => void = () => {}
  let fetches = 0
  const source = {
    levels: [{ level: 0, shape: [2, 2, 2], spacing: [1, 1, 1] }],
    datatypeCode: 2,
    fetchChunk: async ({ signal }: { signal?: AbortSignal }) => {
      fetches++
      await new Promise<void>((r) => {
        release = r
      })
      signal?.throwIfAborted()
      return new Uint8Array([7])
    },
  } as unknown as ChunkedVolumeSource
  const read = createSourceRegionReader(source, {
    maxConcurrentLoads: 4,
    retryAttempts: 1,
  })
  const req = {
    levelIndex: 0,
    texOrigin: [0, 0, 0] as Vec3i,
    texDims: [1, 1, 1] as Vec3i,
    bytesPerVoxel: 1,
    frame: 0,
  }
  const gone = new AbortController()
  const stays = new AbortController()
  const outcome = (p: Promise<unknown>) =>
    p.then(
      () => 'resolved',
      () => 'rejected',
    )
  const aborted = outcome(read({ ...req, signal: gone.signal }))
  const active = read({ ...req, signal: stays.signal })
  await new Promise((r) => setTimeout(r, 0))
  gone.abort()
  release()
  expect(await aborted).toBe('rejected')
  expect([...new Uint8Array((await active) as Uint8Array)]).toEqual([7])
  expect(fetches).toBe(1)
})
