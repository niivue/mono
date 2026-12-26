import { describe, expect, test } from 'bun:test'
import { addColormap } from '@/cmap/NVCmaps'
import type { NVImage } from '@/NVTypes'
import { makeMockVolume, makeNiftiHeader } from '@/testing/volumeFixtures'
import { isRgbaDatatype } from '@/view/NVRenderVolumeData'
import type { Vec3i } from '@/volume/chunking'
import { chunkVolumeGrid } from '@/volume/chunking'
import {
  chunkedDisplayKey,
  chunkModulationForDesc,
  chunkModulationParams,
  chunkOverlayMatrix,
  chunkRGBA,
  coarseFloorKey,
  extractChunkBytes,
  volumeSourceKey,
  wholeVolumeTextureKey,
} from './orientChunked'
import { extractChunkBytesReoriented } from './reorient'
import { rgbAlphaLut } from './utils'

// Build a row-major source buffer where each voxel's value is a deterministic
// function of (x, y, z): byteValue = (z * 100 + y * 10 + x) & 0xff.
function makeSource(
  dims: Vec3i,
  bpv: number,
  fill: (x: number, y: number, z: number, byte: number) => number,
): Uint8Array {
  const [dx, dy, dz] = dims
  const buf = new Uint8Array(dx * dy * dz * bpv)
  for (let z = 0; z < dz; z++) {
    for (let y = 0; y < dy; y++) {
      for (let x = 0; x < dx; x++) {
        const base = ((z * dy + y) * dx + x) * bpv
        for (let b = 0; b < bpv; b++) {
          buf[base + b] = fill(x, y, z, b) & 0xff
        }
      }
    }
  }
  return buf
}

describe('extractChunkBytes', () => {
  test('full-volume extraction (texOrigin=0, texDims=volumeDims) is a pass-through', () => {
    const dims: Vec3i = [4, 3, 2]
    const src = makeSource(dims, 1, (x, y, z) => z * 100 + y * 10 + x)
    const out = extractChunkBytes(src, dims, 1, [0, 0, 0], dims)
    expect(out.length).toBe(src.length)
    expect(Array.from(out)).toEqual(Array.from(src))
  })

  test('single-voxel extraction picks the right CPU byte', () => {
    const dims: Vec3i = [5, 4, 3]
    const src = makeSource(dims, 1, (x, y, z) => z * 100 + y * 10 + x)
    // Voxel (2, 1, 2) — expected value = 2*100 + 1*10 + 2 = 212 → 212 & 0xff
    const out = extractChunkBytes(src, dims, 1, [2, 1, 2], [1, 1, 1])
    expect(out.length).toBe(1)
    expect(out[0]).toBe(212 & 0xff)
  })

  test('multi-voxel extraction preserves row-major ordering', () => {
    const dims: Vec3i = [4, 4, 4]
    const src = makeSource(dims, 1, (x, y, z) => z * 100 + y * 10 + x)
    // Extract a 2x2x2 chunk starting at (1,1,1)
    const out = extractChunkBytes(src, dims, 1, [1, 1, 1], [2, 2, 2])
    expect(out.length).toBe(8)
    // Expected voxels in row-major order: (1,1,1) (2,1,1) (1,2,1) (2,2,1)
    //                                     (1,1,2) (2,1,2) (1,2,2) (2,2,2)
    const expected = [
      1 * 100 + 1 * 10 + 1,
      1 * 100 + 1 * 10 + 2,
      1 * 100 + 2 * 10 + 1,
      1 * 100 + 2 * 10 + 2,
      2 * 100 + 1 * 10 + 1,
      2 * 100 + 1 * 10 + 2,
      2 * 100 + 2 * 10 + 1,
      2 * 100 + 2 * 10 + 2,
    ].map((v) => v & 0xff)
    expect(Array.from(out)).toEqual(expected)
  })

  test('edge chunk at the high corner (no halo overflow)', () => {
    const dims: Vec3i = [4, 4, 4]
    const src = makeSource(dims, 1, (x, y, z) => z * 100 + y * 10 + x)
    // texOrigin (2,2,2), texDims (2,2,2) — exactly reaches the volume boundary
    const out = extractChunkBytes(src, dims, 1, [2, 2, 2], [2, 2, 2])
    expect(out.length).toBe(8)
    expect(out[0]).toBe((2 * 100 + 2 * 10 + 2) & 0xff)
    expect(out[7]).toBe((3 * 100 + 3 * 10 + 3) & 0xff)
  })

  test('asymmetric texOrigin and texDims (different per axis)', () => {
    const dims: Vec3i = [8, 6, 4]
    const src = makeSource(dims, 1, (x, y, z) => z * 100 + y * 10 + x)
    const out = extractChunkBytes(src, dims, 1, [3, 2, 1], [4, 3, 2])
    expect(out.length).toBe(4 * 3 * 2)
    // Spot-check corner voxels
    expect(out[0]).toBe((1 * 100 + 2 * 10 + 3) & 0xff) // (3,2,1)
    expect(out[3]).toBe((1 * 100 + 2 * 10 + 6) & 0xff) // (6,2,1)
    expect(out[out.length - 1]).toBe((2 * 100 + 4 * 10 + 6) & 0xff) // (6,4,2)
  })

  test('bytesPerVoxel=2 copies both bytes per voxel correctly', () => {
    const dims: Vec3i = [3, 2, 2]
    // Pack a uint16 little-endian value = z*100 + y*10 + x at each voxel.
    const src = makeSource(dims, 2, (x, y, z, b) => {
      const v = z * 100 + y * 10 + x
      return b === 0 ? v & 0xff : (v >> 8) & 0xff
    })
    const out = extractChunkBytes(src, dims, 2, [1, 0, 0], [2, 2, 2])
    expect(out.length).toBe(2 * 2 * 2 * 2)
    // First voxel = (1,0,0) → uint16 LE = 1 = [0x01, 0x00]
    expect(out[0]).toBe(0x01)
    expect(out[1]).toBe(0x00)
    // Voxel (2,1,1) → uint16 LE = 112 = [0x70, 0x00]
    // Position in chunk: row-major index 7 → byte offset 14
    expect(out[14]).toBe(112 & 0xff)
    expect(out[15]).toBe((112 >> 8) & 0xff)
  })

  test('bytesPerVoxel=4 copies all four bytes per voxel correctly', () => {
    const dims: Vec3i = [2, 2, 2]
    const src = makeSource(dims, 4, (_x, _y, _z, b) => b + 1) // [1,2,3,4] per voxel
    const out = extractChunkBytes(src, dims, 4, [0, 0, 0], [2, 2, 2])
    for (let i = 0; i < 8; i++) {
      expect(out[i * 4]).toBe(1)
      expect(out[i * 4 + 1]).toBe(2)
      expect(out[i * 4 + 2]).toBe(3)
      expect(out[i * 4 + 3]).toBe(4)
    }
  })

  test('thin-slab chunk (texDims has a 1)', () => {
    const dims: Vec3i = [4, 4, 4]
    const src = makeSource(dims, 1, (x, y, z) => z * 100 + y * 10 + x)
    const out = extractChunkBytes(src, dims, 1, [0, 0, 2], [4, 4, 1])
    expect(out.length).toBe(16)
    // All voxels in this slab have z=2 → byte = 200 + y*10 + x
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 4; x++) {
        expect(out[y * 4 + x]).toBe((200 + y * 10 + x) & 0xff)
      }
    }
  })
})

describe('extractChunkBytesReoriented', () => {
  // Decode the native (nx,ny,nz) of a linear native index, then reproduce the
  // makeSource fill: value = nz*100 + ny*10 + nx.
  function nativeValueAt(nativeIdx: number, nativeDims: Vec3i): number {
    const [ndx, ndy] = nativeDims
    const nx = nativeIdx % ndx
    const ny = Math.floor(nativeIdx / ndx) % ndy
    const nz = Math.floor(nativeIdx / (ndx * ndy))
    return (nz * 100 + ny * 10 + nx) & 0xff
  }

  function expectedRASValue(
    x: number,
    y: number,
    z: number,
    start: number[],
    step: number[],
    nativeDims: Vec3i,
  ): number {
    const nativeIdx =
      start[0] + start[1] + start[2] + x * step[0] + y * step[1] + z * step[2]
    return nativeValueAt(nativeIdx, nativeDims)
  }

  test('identity mapping matches extractChunkBytes', () => {
    const dims: Vec3i = [5, 4, 3]
    const src = makeSource(dims, 1, (x, y, z) => z * 100 + y * 10 + x)
    const start = [0, 0, 0]
    const step = [1, dims[0], dims[0] * dims[1]]
    const plain = extractChunkBytes(src, dims, 1, [1, 1, 0], [3, 2, 3])
    const reor = extractChunkBytesReoriented(
      src,
      1,
      [1, 1, 0],
      [3, 2, 3],
      start,
      step,
    )
    expect(Array.from(reor)).toEqual(Array.from(plain))
  })

  test('x-axis flip (negative step, nonzero start)', () => {
    const nativeDims: Vec3i = [4, 3, 2]
    const src = makeSource(nativeDims, 1, (x, y, z) => z * 100 + y * 10 + x)
    // RAS x = 0 maps to native x = 3; step[0] = -1, start[0] = 3.
    const start = [3, 0, 0]
    const step = [-1, nativeDims[0], nativeDims[0] * nativeDims[1]]
    const rasDims: Vec3i = [4, 3, 2]
    const out = extractChunkBytesReoriented(
      src,
      1,
      [0, 0, 0],
      rasDims,
      start,
      step,
    )
    expect(out.length).toBe(4 * 3 * 2)
    for (let z = 0; z < rasDims[2]; z++) {
      for (let y = 0; y < rasDims[1]; y++) {
        for (let x = 0; x < rasDims[0]; x++) {
          const idx = (z * rasDims[1] + y) * rasDims[0] + x
          expect(out[idx]).toBe(
            expectedRASValue(x, y, z, start, step, nativeDims),
          )
        }
      }
    }
  })

  test('x<->y axis swap with offset chunk', () => {
    const nativeDims: Vec3i = [4, 3, 2]
    const src = makeSource(nativeDims, 1, (x, y, z) => z * 100 + y * 10 + x)
    // RAS x indexes native y, RAS y indexes native x → RAS dims [3,4,2].
    const start = [0, 0, 0]
    const step = [nativeDims[0], 1, nativeDims[0] * nativeDims[1]]
    const texOrigin: Vec3i = [1, 1, 0]
    const texDims: Vec3i = [2, 3, 2]
    const out = extractChunkBytesReoriented(
      src,
      1,
      texOrigin,
      texDims,
      start,
      step,
    )
    expect(out.length).toBe(2 * 3 * 2)
    for (let z = 0; z < texDims[2]; z++) {
      for (let y = 0; y < texDims[1]; y++) {
        for (let x = 0; x < texDims[0]; x++) {
          const idx = (z * texDims[1] + y) * texDims[0] + x
          expect(out[idx]).toBe(
            expectedRASValue(
              texOrigin[0] + x,
              texOrigin[1] + y,
              texOrigin[2] + z,
              start,
              step,
              nativeDims,
            ),
          )
        }
      }
    }
  })

  test('bytesPerVoxel=2 reorients both bytes per voxel', () => {
    const nativeDims: Vec3i = [3, 2, 2]
    // uint16 LE value = z*100 + y*10 + x at each native voxel.
    const src = makeSource(nativeDims, 2, (x, y, z, b) => {
      const v = z * 100 + y * 10 + x
      return b === 0 ? v & 0xff : (v >> 8) & 0xff
    })
    // z-axis flip: RAS z=0 maps to native z=1. start[2] is the linear offset
    // of the last z-slice = (ndz-1) * ndx * ndy.
    const sliceStride = nativeDims[0] * nativeDims[1]
    const start = [0, 0, (nativeDims[2] - 1) * sliceStride]
    const step = [1, nativeDims[0], -sliceStride]
    const rasDims: Vec3i = [3, 2, 2]
    const out = extractChunkBytesReoriented(
      src,
      2,
      [0, 0, 0],
      rasDims,
      start,
      step,
    )
    expect(out.length).toBe(3 * 2 * 2 * 2)
    // RAS (0,0,0) → native (0,0,1) → value 100 = [0x64, 0x00]
    expect(out[0]).toBe(100 & 0xff)
    expect(out[1]).toBe((100 >> 8) & 0xff)
    // RAS (2,1,1) → native (2,1,0) → value 12 = [0x0c, 0x00]
    const idx = ((1 * rasDims[1] + 1) * rasDims[0] + 2) * 2
    expect(out[idx]).toBe(12 & 0xff)
    expect(out[idx + 1]).toBe((12 >> 8) & 0xff)
  })
})

describe('extractChunkBytesReoriented matches a byte-wise reference', () => {
  // The pre-specialization byte loop: every fast path must equal it exactly.
  function reference(
    src: Uint8Array,
    bpv: number,
    [ox, oy, oz]: Vec3i,
    [sx, sy, sz]: Vec3i,
    start: number[],
    step: number[],
  ): Uint8Array {
    const out = new Uint8Array(sx * sy * sz * bpv)
    let d = 0
    for (let z = 0; z < sz; z++)
      for (let y = 0; y < sy; y++)
        for (let x = 0; x < sx; x++) {
          const s =
            (start[0] +
              start[1] +
              start[2] +
              (ox + x) * step[0] +
              (oy + y) * step[1] +
              (oz + z) * step[2]) *
            bpv
          for (let b = 0; b < bpv; b++) out[d++] = src[s + b]
        }
    return out
  }

  // Signed permutation: RAS axis i reads native axis perm[i], flipped when
  // flips bit i is set. Native dims are non-cubic and not tile multiples.
  const nativeDims = [37, 20, 18]
  const nativeStride = [1, nativeDims[0], nativeDims[0] * nativeDims[1]]
  const nVox = nativeDims[0] * nativeDims[1] * nativeDims[2]
  const perms = [
    [0, 1, 2],
    [0, 2, 1],
    [1, 0, 2],
    [1, 2, 0],
    [2, 0, 1],
    [2, 1, 0],
  ]
  function mapping(perm: number[], flips: number) {
    const start = [0, 0, 0]
    const step = [0, 0, 0]
    const rasDims: number[] = []
    for (let i = 0; i < 3; i++) {
      const n = perm[i]
      const flip = (flips >> i) & 1
      rasDims.push(nativeDims[n])
      step[i] = flip ? -nativeStride[n] : nativeStride[n]
      start[i] = flip ? (nativeDims[n] - 1) * nativeStride[n] : 0
    }
    return { start, step, rasDims }
  }

  // Random bytes cover every float bit pattern, NaN payloads included.
  let seed = 12345
  const rand = () => {
    seed = (seed * 1103515245 + 12345) >>> 0
    return seed >>> 24
  }

  for (const bpv of [1, 2, 3, 4, 8]) {
    for (const byteOffset of [0, 1, bpv]) {
      test(`all 48 mappings, bpv=${bpv}, byteOffset=${byteOffset}`, () => {
        const buf = Uint8Array.from(
          { length: nVox * bpv + byteOffset + 3 },
          rand,
        )
        // A subview, as chunkFetch passes for a 4D frame of img.
        const src = buf.subarray(byteOffset, byteOffset + nVox * bpv)
        for (const perm of perms) {
          for (let flips = 0; flips < 8; flips++) {
            const { start, step, rasDims } = mapping(perm, flips)
            // Whole volume, then an interior chunk with partial tiles.
            const boxes: [Vec3i, Vec3i][] = [
              [[0, 0, 0], rasDims as Vec3i],
              [
                [1, 2, 3],
                [rasDims[0] - 3, rasDims[1] - 2, rasDims[2] - 4],
              ],
            ]
            for (const [origin, dims] of boxes) {
              const got = extractChunkBytesReoriented(
                src,
                bpv,
                origin,
                dims,
                start,
                step,
              )
              const want = reference(src, bpv, origin, dims, start, step)
              expect(Buffer.compare(got, want)).toBe(0)
            }
          }
        }
      })
    }
  }
})

describe('chunkRGBA (color chunk → RGBA8)', () => {
  test('isRgbaDatatype flags 128 and 2304 only', () => {
    expect(isRgbaDatatype(128)).toBe(true)
    expect(isRgbaDatatype(2304)).toBe(true)
    expect(isRgbaDatatype(2)).toBe(false)
    expect(isRgbaDatatype(16)).toBe(false)
  })

  test('RGB24 expands 3→4 bytes with opaque alpha', () => {
    // two voxels: (10,20,30) and (40,50,60)
    const rgb = new Uint8Array([10, 20, 30, 40, 50, 60])
    const out = chunkRGBA(rgb, 128)
    expect(Array.from(out)).toEqual([10, 20, 30, 255, 40, 50, 60, 255])
    // A resident volume's window: 30 is clear, 60 opaque.
    const windowed = chunkRGBA(rgb, 128, rgbAlphaLut(30, 60))
    expect([windowed[3], windowed[7]]).toEqual([0, 255])
  })

  test('RGB24 expansion preserves a full chunk extracted at bpv=3', () => {
    // 2x2x1 RGB source; extract the whole thing then expand
    const dims: Vec3i = [2, 2, 1]
    const src = makeSource(dims, 3, (x, y, _z, b) => x * 50 + y * 20 + b)
    const chunk = extractChunkBytes(src, dims, 3, [0, 0, 0], dims)
    const rgba = chunkRGBA(chunk, 128)
    expect(rgba.length).toBe(2 * 2 * 1 * 4)
    // voxel (1,1): src value x*50+y*20+b = 50+20+b
    const v11 = (1 * 2 + 1) * 4
    expect(rgba[v11]).toBe(70)
    expect(rgba[v11 + 1]).toBe(71)
    expect(rgba[v11 + 2]).toBe(72)
    expect(rgba[v11 + 3]).toBe(255)
  })

  test('RGBA32 passes through unchanged', () => {
    const rgba = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])
    const out = chunkRGBA(rgba, 2304)
    expect(out).toBe(rgba) // same reference, already RGBA8
  })

  test('throws for a non-color datatype', () => {
    expect(() => chunkRGBA(new Uint8Array(4), 16)).toThrow()
  })
})

describe('chunkedDisplayKey', () => {
  const makeVol = (overrides: Record<string, unknown> = {}): NVImage =>
    makeMockVolume({ calMax: 100, ...overrides } as Partial<NVImage>)

  test('identical display state produces an identical key', () => {
    expect(chunkedDisplayKey(makeVol())).toBe(chunkedDisplayKey(makeVol()))
  })

  test.each([
    ['colormap', { colormap: 'hot' }],
    ['isColormapInverted', { isColormapInverted: true }],
    ['colormapNegative', { colormapNegative: 'winter' }],
    ['calMin', { calMin: 5 }],
    ['calMax', { calMax: 50 }],
    ['colormapType', { colormapType: 1 }],
    ['frame4D', { frame4D: 3 }],
    // An isDirty edit of an in-memory chunked volume must re-stream it.
    ['_dataVersion', { _dataVersion: 1 }],
  ])('a changed %s changes the key', (_field, overrides) => {
    expect(chunkedDisplayKey(makeVol(overrides))).not.toBe(
      chunkedDisplayKey(makeVol()),
    )
  })

  test('re-registering the colormap changes the key', () => {
    // Same name, new colors: the resident chunks bake the old LUT in.
    const before = chunkedDisplayKey(makeVol({ colormap: 'chunkKeyCmap' }))
    addColormap('chunkKeyCmap', { R: [0, 255], G: [0, 0], B: [0, 0] })
    expect(chunkedDisplayKey(makeVol({ colormap: 'chunkKeyCmap' }))).not.toBe(
      before,
    )
  })

  // Resident chunk textures bake the modulator in, so the key has to move
  // when a modulator appears, changes identity/window (its `key`), swaps
  // RGB<->alpha (`mode`), or goes away -- else the uploader is never rebuilt
  // and the bricks keep the stale gating.
  const modA = {
    weight: new Float32Array(1),
    dims: [1, 1, 1] as [number, number, number],
    mtx: new Float32Array(16),
    mode: 2,
    key: 'mod-a',
  }
  test('a modulator is part of the key', () => {
    const plain = chunkedDisplayKey(makeVol())
    const modulated = chunkedDisplayKey(makeVol(), modA)
    expect(modulated).not.toBe(plain)
    expect(chunkedDisplayKey(makeVol(), modA)).toBe(modulated)
    expect(chunkedDisplayKey(makeVol(), { ...modA, key: 'mod-b' })).not.toBe(
      modulated,
    )
    expect(chunkedDisplayKey(makeVol(), { ...modA, mode: 1 })).not.toBe(
      modulated,
    )
    expect(chunkedDisplayKey(makeVol(), null)).toBe(plain)
  })

  test('a rebuilt label LUT object changes the key even with equal contents', () => {
    const lutA = { lut: Uint8Array.from([1, 2, 3, 4]) }
    const lutB = { lut: Uint8Array.from([1, 2, 3, 4]) }
    const keyA = chunkedDisplayKey(makeVol({ colormapLabel: lutA }))
    const keyASame = chunkedDisplayKey(makeVol({ colormapLabel: lutA }))
    const keyB = chunkedDisplayKey(makeVol({ colormapLabel: lutB }))
    expect(keyA).toBe(keyASame)
    expect(keyA).not.toBe(keyB)
  })
})

describe('chunkModulationParams', () => {
  const mod = {
    weight: new Float32Array([0.25, 0.5]),
    dims: [2, 1, 1] as [number, number, number],
    // Non-trivial matrix so every scale/offset term is exercised.
    mtx: new Float32Array([
      0.5, 0, 0, 0.1, 0, 2, 0, 0.2, 0, 0, 1, 0.3, 0, 0, 0, 1,
    ]),
    mode: 2,
    key: 'k',
  }
  const scale = [0.5, 0.25, 1]
  const offset = [0.5, 0.75, 0]

  test('passes null through for an unmodulated overlay', () => {
    expect(chunkModulationParams(null, scale, offset)).toBeNull()
  })

  test('re-targets only the matrix, exactly as chunkOverlayMatrix does', () => {
    const out = chunkModulationParams(mod, scale, offset)
    expect(out).not.toBeNull()
    if (!out) return
    expect(Array.from(out.mtx)).toEqual(
      Array.from(chunkOverlayMatrix(mod.mtx, scale, offset)),
    )
    // The modulator texture is whole, so everything that describes it is shared.
    expect(out.weight).toBe(mod.weight)
    expect(out.dims).toBe(mod.dims)
    expect(out.mode).toBe(mod.mode)
    expect(out.key).toBe(mod.key)
    // And the caller's full-volume params are left intact for the next chunk.
    expect(mod.mtx[3]).toBeCloseTo(0.1)
  })

  test('a chunk-local coordinate lands where the whole volume would', () => {
    // Whole-volume output coord o maps to modulator coord m = M * o. For a
    // chunk, local coord c lifts to o = c * scale + offset, so the chunked
    // matrix applied to c must equal M applied to o.
    const out = chunkModulationParams(mod, scale, offset)
    if (!out) throw new Error('expected params')
    const c = [0.3, 0.6, 0.9, 1]
    const o = [
      c[0] * scale[0] + offset[0],
      c[1] * scale[1] + offset[1],
      c[2] * scale[2] + offset[2],
      1,
    ]
    const apply = (m: Float32Array, v: number[], k: number): number =>
      m[k * 4] * v[0] +
      m[k * 4 + 1] * v[1] +
      m[k * 4 + 2] * v[2] +
      m[k * 4 + 3] * v[3]
    for (let k = 0; k < 3; k++) {
      expect(apply(out.mtx, c, k)).toBeCloseTo(apply(mod.mtx, o, k), 6)
    }
  })
})

describe('chunkModulationForDesc', () => {
  const mod = {
    weight: new Float32Array([1]),
    dims: [1, 1, 1] as [number, number, number],
    mtx: new Float32Array([
      0.5, 0, 0, 0.1, 0, 2, 0, 0.2, 0, 0, 1, 0.3, 0, 0, 0, 1,
    ]),
    mode: 1,
    key: 'k',
  }
  // A 2x2x2 grid over 40x60x80 with a 3-voxel halo: interior bricks carry a
  // halo on one side and the boundary clips it, so texOrigin/texDims differ
  // from the un-haloed voxelOrigin/voxelDims and from each other.
  const plan = chunkVolumeGrid([40, 60, 80], [2, 2, 2], 4096, [3, 3, 3])

  test('passes null through', () => {
    expect(chunkModulationForDesc(null, plan.chunks[0], plan)).toBeNull()
  })

  test('lifts by the brick TEXTURE box (halo included), not its data box', () => {
    const desc = plan.chunks[plan.chunks.length - 1]
    expect(desc.haloLow).not.toEqual([0, 0, 0])
    const [dx, dy, dz] = plan.volumeDims
    const expected = chunkModulationParams(
      mod,
      [desc.texDims[0] / dx, desc.texDims[1] / dy, desc.texDims[2] / dz],
      [desc.texOrigin[0] / dx, desc.texOrigin[1] / dy, desc.texOrigin[2] / dz],
    )
    const out = chunkModulationForDesc(mod, desc, plan)
    if (!out || !expected) throw new Error('expected params')
    expect(Array.from(out.mtx)).toEqual(Array.from(expected.mtx))
    expect(out.weight).toBe(mod.weight)
    expect(out.mode).toBe(mod.mode)
    expect(out.key).toBe(mod.key)
  })

  test('the first brick of an un-haloed origin is the identity lift on its box', () => {
    // Brick 0 starts at the volume origin (no low halo), so offset is zero and
    // the scale is just its texture extent over the volume.
    const desc = plan.chunks[0]
    expect(desc.texOrigin).toEqual([0, 0, 0])
    const out = chunkModulationForDesc(mod, desc, plan)
    if (!out) throw new Error('expected params')
    const [dx, dy, dz] = plan.volumeDims
    const [tx, ty, tz] = desc.texDims
    // Row 0 of M is [0.5, 0, 0, 0.1]: the x scale folds into the x column and
    // the translation is untouched with a zero offset.
    expect(out.mtx[0]).toBeCloseTo(0.5 * (tx / dx))
    expect(out.mtx[3]).toBeCloseTo(0.1)
    expect(out.mtx[5]).toBeCloseTo(2 * (ty / dy))
    expect(out.mtx[10]).toBeCloseTo(1 * (tz / dz))
  })

  test('a coarse brick lifts by its own level grid', () => {
    // One level-1 brick holds the whole 40x60x80 volume in 20x30x40 voxels.
    const coarse = {
      ...chunkVolumeGrid([20, 30, 40], [1, 1, 1], 4096),
      volumeDims: [40, 60, 80] as Vec3i,
      levelDims: [
        [40, 60, 80],
        [20, 30, 40],
      ] as Vec3i[],
    }
    const desc = { ...coarse.chunks[0], sourceLevel: 1 }
    const out = chunkModulationForDesc(mod, desc, coarse)
    expect(Array.from(out?.mtx ?? [])).toEqual(Array.from(mod.mtx))
  })
})

describe('coarseFloorKey', () => {
  const IMG = new Uint8Array(8)
  const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
  const makeVol = (overrides: Record<string, unknown> = {}): NVImage =>
    makeMockVolume(
      {
        url: '/coarse.nii.gz',
        name: 'coarse',
        img: IMG,
        calMax: 100,
        hdr: makeNiftiHeader({ datatypeCode: 2 }),
        ...overrides,
      } as Partial<NVImage>,
      [2, 2, 2],
    )
  const key = (vol: NVImage, mtx: number[] = IDENTITY) =>
    coarseFloorKey(vol, mtx)

  test('identical floor state produces an identical key', () => {
    expect(key(makeVol())).toBe(key(makeVol()))
  })

  const label = { lut: new Uint8Array(8), min: 0 }
  test.each([
    ['url', { url: '/other.nii.gz' }],
    ['colormap', { colormap: 'hot' }],
    ['colormapNegative', { colormapNegative: 'winter' }],
    ['isColormapInverted', { isColormapInverted: true }],
    ['calMin', { calMin: 5 }],
    ['calMax', { calMax: 50 }],
    ['calMinNeg', { calMinNeg: -50 }],
    ['calMaxNeg', { calMaxNeg: -5 }],
    ['_dataVersion', { _dataVersion: 1 }],
    ['colormapType', { colormapType: 1 }],
    ['frame4D', { frame4D: 1 }],
    ['scl_slope', { hdr: { datatypeCode: 2, scl_slope: 2, scl_inter: 0 } }],
    // The orient pass also bakes these, which the chunk key alone misses.
    ['img buffer', { img: new Uint8Array(8) }],
    ['img view offset', { img: new Uint8Array(IMG.buffer, 4, 4) }],
    ['img view length', { img: new Uint8Array(IMG.buffer, 0, 4) }],
    ['RAS grid', { dimsRAS: [3, 2, 2, 4] }],
    [
      'RGB datatype',
      { hdr: { datatypeCode: 128, scl_slope: 1, scl_inter: 0 } },
    ],
  ])('a changed %s changes the key', (_field, overrides) => {
    expect(key(makeVol(overrides))).not.toBe(key(makeVol()))
  })

  test('a changed label outline width changes the key', () => {
    expect(key(makeVol({ colormapLabel: label, atlasOutline: 2 }))).not.toBe(
      key(makeVol({ colormapLabel: label, atlasOutline: 0 })),
    )
  })

  test('a changed orient matrix changes the key', () => {
    const shifted = IDENTITY.slice()
    shifted[3] = 1
    expect(key(makeVol(), shifted)).not.toBe(key(makeVol()))
  })

  test('re-registering the colormap changes the key', () => {
    const before = key(makeVol({ colormap: 'floorKeyCmap' }))
    addColormap('floorKeyCmap', { R: [0, 255], G: [0, 0], B: [0, 0] })
    expect(key(makeVol({ colormap: 'floorKeyCmap' }))).not.toBe(before)
  })
})

describe('wholeVolumeTextureKey', () => {
  // A multi-instance _texCache entry is reused by url/name, so this key is all
  // that tells it a baked texture went stale.
  const makeVol = (overrides: Record<string, unknown> = {}): NVImage =>
    makeMockVolume({
      img: undefined,
      calMax: 100,
      hdr: makeNiftiHeader({ datatypeCode: 16 }),
      ...overrides,
    } as Partial<NVImage>)
  const mod = {
    weight: new Float32Array(1),
    dims: [1, 1, 1] as [number, number, number],
    mtx: new Float32Array(16),
    mode: 1,
    key: 'mod-a',
  }

  const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
  const key = (
    vol: NVImage,
    modulation: typeof mod | null = null,
    mtx: number[] = IDENTITY,
  ) => wholeVolumeTextureKey(vol, mtx, modulation)

  test('identical state produces an identical key', () => {
    expect(key(makeVol(), mod)).toBe(key(makeVol(), mod))
  })

  test.each([
    ['_dataVersion', { _dataVersion: 1 }],
    ['colormap', { colormap: 'hot' }],
    ['colormapNegative', { colormapNegative: 'winter' }],
    ['isColormapInverted', { isColormapInverted: true }],
    ['calMin', { calMin: 5 }],
    ['calMax', { calMax: 50 }],
    ['calMinNeg', { calMinNeg: -50 }],
    ['colormapType', { colormapType: 1 }],
    ['frame4D', { frame4D: 1 }],
  ])('a changed %s changes the key', (_field, overrides) => {
    expect(key(makeVol(overrides))).not.toBe(key(makeVol()))
  })

  test('the modulator, its data and its mode are part of the key', () => {
    const plain = key(makeVol())
    const modulated = key(makeVol(), mod)
    expect(modulated).not.toBe(plain)
    // The modulation key carries the modulator's _dataVersion.
    expect(key(makeVol(), { ...mod, key: 'mod-a-v2' })).not.toBe(modulated)
    expect(key(makeVol(), { ...mod, mode: 2 })).not.toBe(modulated)
  })

  test('a new RAS grid or orient matrix changes the key', () => {
    // setVolumeAffine recomputes the RAS mapping the bake reslices through.
    const base = key(makeVol({ dimsRAS: [3, 4, 5, 6] }))
    expect(key(makeVol({ dimsRAS: [3, 5, 4, 6] }))).not.toBe(base)
    const shifted = [...IDENTITY]
    shifted[3] = 0.25
    expect(key(makeVol({ dimsRAS: [3, 4, 5, 6] }), null, shifted)).not.toBe(
      base,
    )
    const modMoved = { ...mod, mtx: new Float32Array(IDENTITY) }
    expect(key(makeVol(), modMoved)).not.toBe(key(makeVol(), mod))
  })

  test('re-registering the colormap changes the key', () => {
    const before = key(makeVol({ colormap: 'wholeKeyCmap' }))
    addColormap('wholeKeyCmap', { R: [0, 255], G: [0, 0], B: [0, 0] })
    expect(key(makeVol({ colormap: 'wholeKeyCmap' }))).not.toBe(before)
  })

  test('a label volume keys its LUT and outline width', () => {
    const label = { lut: Uint8Array.from([1, 2, 3, 4]), min: 0 }
    const base = key(makeVol({ colormapLabel: label }))
    expect(
      key(makeVol({ colormapLabel: { ...label, lut: label.lut } })),
    ).not.toBe(base)
    expect(key(makeVol({ colormapLabel: label, atlasOutline: 1 }))).not.toBe(
      base,
    )
    // A scalar volume never outlines, so the width is not part of its key.
    expect(key(makeVol({ atlasOutline: 1 }))).toBe(key(makeVol()))
  })

  test('an RGB/RGBA volume keys its voxels, not its colormap', () => {
    const img = new Uint8Array(4)
    const rgba = (overrides: Record<string, unknown> = {}) =>
      makeVol({
        hdr: { datatypeCode: 2304, scl_slope: 1, scl_inter: 0 },
        img,
        dims: [3, 1, 1, 1],
        dimsRAS: [3, 1, 1, 1],
        img2RASstart: [0, 0, 0],
        img2RASstep: [1, 1, 1],
        ...overrides,
      })
    const base = key(rgba())
    expect(key(rgba({ colormap: 'hot' }))).toBe(base)
    expect(key(rgba({ _dataVersion: 1 }))).not.toBe(base)
    expect(key(rgba({ _modulationData: new Float32Array(1) }))).not.toBe(base)
  })
})

describe('volumeSourceKey', () => {
  // Both renderers cache by url or name, so this key is what tells a cached
  // texture that a different image now holds that url or name.
  const vol = (overrides: Record<string, unknown> = {}) =>
    ({
      colormap: 'gray',
      colormapNegative: '',
      isColormapInverted: false,
      colormapLabel: null,
      calMin: 0,
      calMax: 100,
      calMinNeg: Number.NaN,
      calMaxNeg: Number.NaN,
      colormapType: 0,
      frame4D: 0,
      hdr: { datatypeCode: 16, scl_slope: 1, scl_inter: 0 },
      name: 'same.nii',
      ...overrides,
    }) as unknown as NVImage

  test('the same voxels or source give the same key', () => {
    const img = new Float32Array(8)
    const source = () => new ArrayBuffer(0)
    expect(volumeSourceKey(vol({ img }))).toBe(volumeSourceKey(vol({ img })))
    expect(volumeSourceKey(vol({ chunkSource: source }))).toBe(
      volumeSourceKey(vol({ chunkSource: source })),
    )
  })

  test('a replaced image under the same name gets a new key', () => {
    const a = vol({ img: new Float32Array(8) })
    const b = vol({ img: new Float32Array(8) })
    expect(volumeSourceKey(b)).not.toBe(volumeSourceKey(a))
    const shared = new Float32Array(16)
    expect(volumeSourceKey(vol({ img: shared.subarray(8) }))).not.toBe(
      volumeSourceKey(vol({ img: shared.subarray(0, 8) })),
    )
    const s1 = () => new ArrayBuffer(0)
    const s2 = () => new ArrayBuffer(0)
    expect(volumeSourceKey(vol({ chunkSource: s2 }))).not.toBe(
      volumeSourceKey(vol({ chunkSource: s1 })),
    )
  })

  test('the whole-volume key changes with the source, display state equal', () => {
    // A reloaded image starts at _dataVersion 0 like the one it replaces, so
    // without the source the two keys were equal and the old texture stayed.
    const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
    const a = vol({ img: new Float32Array(8) })
    const b = vol({ img: new Float32Array(8) })
    expect(wholeVolumeTextureKey(b, IDENTITY)).not.toBe(
      wholeVolumeTextureKey(a, IDENTITY),
    )
    const rgb = { datatypeCode: 128, scl_slope: 1, scl_inter: 0 }
    const c = vol({ hdr: rgb, img: new Uint8Array(24), dimsRAS: [3, 2, 2, 2] })
    const d = vol({ hdr: rgb, img: new Uint8Array(24), dimsRAS: [3, 2, 2, 2] })
    expect(wholeVolumeTextureKey(d, IDENTITY)).not.toBe(
      wholeVolumeTextureKey(c, IDENTITY),
    )
  })
})
