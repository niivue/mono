import { describe, expect, test } from 'bun:test'
import { mat4, vec3 } from 'gl-matrix'
import { zoomPan2DAbout } from '@/math/NVTransforms'
import { createOrientCube } from '@/mesh/NVShapes'
import { LAYOUT_DEFAULTS, SLICE_TYPE } from '@/NVConstants'
import type NVModel from '@/NVModel'
import { orientCubeMvp } from './NVOrientCube'
import {
  fitSlicesFromModel,
  panToShow,
  type SliceTile,
  sliceTileMatrices,
  tileVisibleWindowMM,
  zoomExtents,
} from './NVSliceLayout'
import { sliceEdgeLabels } from './orientationLabels'

type Triple = [number, number, number]

// [horizontal, vertical, depth] axis of each plane
const PLANE_AXES = [
  [0, 1, 2],
  [0, 2, 1],
  [1, 2, 0],
]

/** tex2mm from the mm edges of the whole grid, centered on the origin. */
function grid(i: Triple, j: Triple, k: Triple): mat4 {
  const o = [0, 1, 2].map((r) => -(i[r] + j[r] + k[r]) / 2)
  return mat4.fromValues(
    ...([i, j, k].flatMap((e) => [...e, 0]).concat(o, 1) as Parameters<
      typeof mat4.fromValues
    >),
  )
}

// dev-images shear.nii.gz: a gantry-tilted CT
const SHEARED = grid([147.6, 0, 0], [0, 193.1, 64.6], [0, 0, 128])
// Sagittal slices turned 12.5 degrees in plane, like a typical MPRAGE
const [C, S] = [Math.cos(0.218), Math.sin(0.218)]
const TURNED = grid([170, 0, 0], [0, 256 * C, 256 * S], [0, -256 * S, 256 * C])

const WORLD = { isRadiological: false }

function modelOf(tex2mm: mat4, layout = {}, pan = [0, 0, 0, 1]): NVModel {
  return {
    isSpatialViewHidden: () => false,
    extentsMin: vec3.fromValues(-200, -200, -200),
    extentsMax: vec3.fromValues(200, 200, 200),
    tex2mm,
    volumes: [{}],
    layout: { ...LAYOUT_DEFAULTS, sliceAlignment: 'image', ...layout },
    scene: { pan2Dxyzmm: pan },
    ui: {},
  } as unknown as NVModel
}

const tilesOf = (model: NVModel): SliceTile[] =>
  fitSlicesFromModel(model, [900, 600], 0).screenSlices.filter(
    (t) => t.axCorSag < SLICE_TYPE.MULTIPLANAR,
  )

describe('image-space layout', () => {
  test('keeps one mm scale in every tile of a sheared volume', () => {
    for (const isEqualSize of [false, true]) {
      const tiles = tilesOf(modelOf(SHEARED, { isEqualSize }))
      expect(tiles).toHaveLength(3)
      expect(tiles.every((t) => t.frame)).toBe(true)
      const scales = tiles.flatMap((tile) => {
        const [, , w, h] = tile.leftTopWidthHeight as number[]
        const { mnMM, mxMM } = tile.screen as NonNullable<SliceTile['screen']>
        return [w / (mxMM[0] - mnMM[0]), h / (mxMM[1] - mnMM[1])]
      })
      for (const scale of scales) expect(scale).toBeCloseTo(scales[0], 3)
    }
  })

  test('tiles span the voxel edges, not the scene or the sheared outline', () => {
    const edges = [147.6, Math.hypot(193.1, 64.6), 128]
    for (const sliceType of [0, 1, 2, SLICE_TYPE.MULTIPLANAR]) {
      const layout = { sliceType, isSingleViewFillCanvas: false }
      for (const { axCorSag, screen } of tilesOf(modelOf(SHEARED, layout))) {
        const [h, v] = PLANE_AXES[axCorSag]
        expect(screen?.fovMM[0]).toBeCloseTo(edges[h], 3)
        expect(screen?.fovMM[1]).toBeCloseTo(edges[v], 3)
      }
    }
  })

  test('a sheared slice is a rectangle that stays put while scrolling', () => {
    const model = modelOf(SHEARED)
    for (const tile of tilesOf(model)) {
      const [h, v, d] = PLANE_AXES[tile.axCorSag]
      const corner = (a: number, b: number, depth: number) => {
        const f: Triple = [0, 0, 0]
        f[h] = a
        f[v] = b
        f[d] = depth
        const mm = vec3.transformMat4(vec3.create(), f, SHEARED)
        return clip(model, tile, mm)
      }
      const [left, bottom] = corner(0, 0, 0)
      const [right, top] = corner(1, 1, 0)
      for (const depth of [0, 0.5, 1]) {
        for (const a of [0, 1]) {
          for (const b of [0, 1]) {
            const [x, y] = corner(a, b, depth)
            expect(x).toBeCloseTo(a ? right : left, 4)
            expect(y).toBeCloseTo(b ? top : bottom, 4)
          }
        }
      }
    }
  })

  test('a null mosaic string is empty, as in world space', () => {
    const tiles = tilesOf(modelOf(SHEARED, { mosaicString: null }))
    expect(tiles).toHaveLength(3)
    expect(tiles.every((t) => t.frame)).toBe(true)
  })

  test('only frames layouts that follow the voxel grid', () => {
    const framed = (layout: object) =>
      tilesOf(modelOf(SHEARED, layout)).some((t) => t.frame)
    expect(framed({})).toBe(true)
    expect(framed({ sliceType: SLICE_TYPE.AXIAL })).toBe(true)
    expect(framed({ sliceAlignment: 'world' })).toBe(false)
    expect(framed({ mosaicString: 'A 0 C 0' })).toBe(false)
    const customLayout = [{ sliceType: 0, position: [0, 0, 1, 1] }]
    expect(framed({ customLayout })).toBe(false)
  })
})

test('edge letters add a second letter when the tile is turned', () => {
  const labels = (tex2mm: mat4, sliceType: number) => {
    const [tile] = tilesOf(modelOf(tex2mm, { sliceType }))
    return sliceEdgeLabels(sliceType, WORLD, tile.frame)
  }
  expect(labels(TURNED, SLICE_TYPE.SAGITTAL)).toEqual({
    left: 'PI',
    right: 'AS',
    top: 'SP',
    bottom: 'IA',
  })
  const straight = grid([170, 0, 0], [0, 256, 0], [0, 0, 256])
  for (const plane of [0, 1, 2]) {
    expect(labels(straight, plane)).toEqual(
      sliceEdgeLabels(plane, WORLD) as NonNullable<
        ReturnType<typeof sliceEdgeLabels>
      >,
    )
  }
})

/** Where a world point lands in a tile, as clip x and y (-1 to 1 is on screen). */
function clip(model: NVModel, tile: SliceTile, point: vec3): vec3 {
  const [mvp] = sliceTileMatrices(model, tile, false)
  return vec3.transformMat4(vec3.create(), point, mvp)
}

test('panToShow brings a point into every tile of a sheared volume', () => {
  for (const f of [
    [0.95, 0.9, 0.05],
    [0.1, 0.02, 0.97],
  ] as Triple[]) {
    const point = vec3.transformMat4(vec3.create(), f, SHEARED)
    const pan = [0, 0, 0, 3]
    const before = modelOf(SHEARED, {}, pan)
    const tiles = tilesOf(before)
    const offscreen = tiles.filter((tile) => {
      const [x, y] = clip(before, tile, point)
      return Math.abs(x) > 1 || Math.abs(y) > 1
    })
    expect(offscreen.length).toBeGreaterThan(0)
    const next = panToShow(tiles, pan, point)
    const after = modelOf(SHEARED, {}, [...next, 3])
    for (const tile of tiles) {
      const [x, y] = clip(after, tile, point)
      expect(Math.abs(x)).toBeLessThan(1.001)
      expect(Math.abs(y)).toBeLessThan(1.001)
    }
    // Already visible: the pan stays exactly as it is
    expect(panToShow(tiles, [...next, 3], point)).toEqual(next)
  }
})

test('panToShow works when every plane is sheared', () => {
  const m = grid([143.5, 33.7, 27.7], [39.7, 201.9, -15], [-22, 29.9, 123.6])
  const layout = { multiplanarType: 1 }
  const pan = [19.9, -41.7, -28.1, 7.8]
  const point = vec3.transformMat4(vec3.create(), [0.28, 0.31, 0.18], m)
  const tiles = tilesOf(modelOf(m, layout, pan))
  const next = [...panToShow(tiles, pan, point), pan[3]]
  const after = modelOf(m, layout, next)
  for (const tile of tiles) {
    const [x, y] = clip(after, tile, point)
    expect(Math.abs(x)).toBeLessThan(1.001)
    expect(Math.abs(y)).toBeLessThan(1.001)
  }
})

test('the visible window covers everything on screen in a tilted tile', () => {
  for (const tex2mm of [SHEARED, TURNED]) {
    const model = modelOf(tex2mm, {}, [12, -9, 20, 2])
    for (const tile of tilesOf(model)) {
      const window = tileVisibleWindowMM(tile, model.scene.pan2Dxyzmm)
      const [mvp] = sliceTileMatrices(model, tile, false)
      const inverse = mat4.create()
      mat4.invert(inverse, mvp)
      const center = clip(model, tile, vec3.create())
      for (const x of [-1, 0.3, 1]) {
        for (const y of [-1, 0.5, 1]) {
          const p = vec3.transformMat4(
            vec3.create(),
            [x, y, center[2]],
            inverse,
          )
          window?.forEach((w, axis) => {
            if (!w) return
            expect(p[axis]).toBeGreaterThan(w.minMM - 1e-2)
            expect(p[axis]).toBeLessThan(w.maxMM + 1e-2)
          })
        }
      }
      expect(window?.filter(Boolean)).toHaveLength(2)
    }
  }
})

test('normals stay perpendicular to a surface on a sheared slice', () => {
  const layout = { sliceType: SLICE_TYPE.AXIAL }
  const model = modelOf(SHEARED, layout)
  const [tile] = tilesOf(model)
  const [, modelMatrix, normalMatrix] = sliceTileMatrices(model, tile, false)
  const turn = (m: mat4, [x, y, z]: Triple) =>
    vec3.fromValues(
      m[0] * x + m[4] * y + m[8] * z,
      m[1] * x + m[5] * y + m[9] * z,
      m[2] * x + m[6] * y + m[10] * z,
    )
  const normal = turn(normalMatrix, [0.6, 0, 0.8])
  expect(vec3.length(normal)).toBeGreaterThan(0.1)
  for (const tangent of [
    [0.8, 0, -0.6],
    [0, 1, 0],
  ] as Triple[]) {
    expect(vec3.dot(normal, turn(modelMatrix, tangent))).toBeCloseTo(0, 5)
  }
})

test('zoom is anchored about the volume, not a scene it is off-center in', () => {
  const model = modelOf(SHEARED)
  model.extentsMax = vec3.fromValues(200, 500, 300)
  const tiles = tilesOf(model)
  const anchor = vec3.fromValues(20, -30, 10)
  const before = tiles.map((tile) => clip(model, tile, anchor))
  const pan = zoomPan2DAbout(
    model.scene.pan2Dxyzmm,
    2.5,
    anchor,
    ...zoomExtents(model, tiles),
  )
  const zoomed = modelOf(SHEARED, {}, [...pan, 2.5])
  tiles.forEach((tile, i) => {
    const [x, y] = clip(zoomed, tile, anchor)
    expect(x).toBeCloseTo(before[i][0], 4)
    expect(y).toBeCloseTo(before[i][1], 4)
  })
})

test('a thin volume does not clip the rest of the scene', () => {
  const thin = grid([220, 0, 0], [0, 220, 0], [0, 30, 5])
  for (const sliceType of [SLICE_TYPE.AXIAL, SLICE_TYPE.MULTIPLANAR]) {
    const model = modelOf(thin, { sliceType })
    for (const tile of tilesOf(model)) {
      for (let c = 0; c < 8; c++) {
        const corner = [1, 2, 4].map((bit) => (c & bit ? 200 : -200)) as Triple
        const z = clip(model, tile, vec3.fromValues(...corner))[2]
        expect(Math.abs(z)).toBeLessThan(1)
      }
    }
  }
})

test('panToShow works in a scene a few hundred nanometers wide', () => {
  const tiny = mat4.clone(TURNED)
  for (let i = 0; i < 15; i++) if (i % 4 < 3) tiny[i] *= 1e-6
  const pan = [0, 0, 0, 10]
  const point = vec3.transformMat4(vec3.create(), [0.62, 0.62, 0.62], tiny)
  const tiles = tilesOf(modelOf(tiny, {}, pan))
  const after = modelOf(tiny, {}, [...panToShow(tiles, pan, point), 10])
  for (const tile of tiles) {
    const [x, y] = clip(after, tile, point)
    expect(Math.abs(x)).toBeLessThan(1.001)
    expect(Math.abs(y)).toBeLessThan(1.001)
  }
})

test('scrolling a volume far from the origin does not change the pan', () => {
  const far = grid([19, 4, 3], [-4, 19, 2], [-3, -3, 19])
  for (const [i, offset] of [900, -1200, 1500].entries()) far[12 + i] += offset
  const at = (z: number) =>
    vec3.transformMat4(vec3.create(), [0.83, 0.79, z], far)
  const layout = { sliceType: SLICE_TYPE.AXIAL }
  const tiles = tilesOf(modelOf(far, layout))
  // Scene pan is float32
  const pan = new Float32Array([0, 0, 0, 4])
  pan.set(panToShow(tiles, pan, at(0.5)))
  const start = Array.from(pan.subarray(0, 3))
  expect(start).not.toEqual([0, 0, 0])
  for (let step = 0; step <= 200; step++) {
    expect(panToShow(tiles, pan, at(step / 200))).toEqual(start as Triple)
  }
})

describe('2D orientation cube', () => {
  const { positions, indices } = createOrientCube()
  const vertex = (i: number): Triple => [
    positions[3 * i],
    positions[3 * i + 1],
    positions[3 * i + 2],
  ]
  // Cube space, as its letters are placed: P is at +y
  const FACES: Record<string, Triple> = {
    L: [-1, 0, 0],
    R: [1, 0, 0],
    A: [0, -1, 0],
    P: [0, 1, 0],
    S: [0, 0, 1],
    I: [0, 0, -1],
  }

  /** Letters of the faces that back-face culling leaves, largest first. */
  function seen(mvp: mat4): string {
    const area = new Map<string, number>()
    for (let t = 0; t < indices.length; t += 3) {
      const corners = [0, 1, 2].map((k) => vertex(indices[t + k]))
      const letter = Object.keys(FACES).find((name) =>
        corners.every((c) => vec3.dot(c, FACES[name]) > 0.99),
      )
      if (!letter) continue
      const [a, b, c] = corners.map((p) =>
        vec3.transformMat4(vec3.create(), p, mvp),
      )
      const ccw = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
      if (ccw > 1e-7) area.set(letter, (area.get(letter) ?? 0) + ccw)
    }
    return [...area]
      .sort((a, b) => b[1] - a[1])
      .map(([letter]) => letter)
      .join('')
  }

  const cubeOf = (tex2mm: mat4, layout: object, isShown = true) => {
    const model = modelOf(tex2mm, layout)
    Object.assign(model.ui, { isOrientCube2DVisible: isShown })
    const [tile] = tilesOf(model)
    return { model, tile, mvp: orientCubeMvp(model, tile, 1, false) as mat4 }
  }

  test('faces the viewer and agrees with the edge letters', () => {
    const straight = grid([170, 0, 0], [0, 256, 0], [0, 0, 256])
    const near = [
      ['S', 'I'],
      ['P', 'A'],
      ['R', 'L'],
    ]
    for (const sliceType of [0, 1, 2]) {
      for (const isRadiological of [false, true]) {
        for (const rotation2D of [0, 90, 180, 270]) {
          for (const isFlipped2DHorizontal of [false, true]) {
            for (const sliceAlignment of ['world', 'image']) {
              const { model, mvp } = cubeOf(straight, {
                sliceType,
                sliceAlignment,
                isRadiological,
                rotation2D,
                isFlipped2DHorizontal,
              })
              // A flip shows the slice from behind
              const side = isRadiological !== isFlipped2DHorizontal ? 1 : 0
              expect(seen(mvp)).toBe(near[sliceType][side])
              const edges = sliceEdgeLabels(sliceType, model.layout)
              const at = (letter: string) => {
                const origin = vec3.transformMat4(vec3.create(), [0, 0, 0], mvp)
                const end = vec3.transformMat4(
                  vec3.create(),
                  FACES[letter],
                  mvp,
                )
                return vec3.subtract(end, end, origin)
              }
              expect(at(edges?.right ?? '')[0]).toBeGreaterThan(0.01)
              expect(at(edges?.left ?? '')[0]).toBeLessThan(-0.01)
              expect(at(edges?.top ?? '')[1]).toBeGreaterThan(0.01)
              expect(at(edges?.bottom ?? '')[1]).toBeLessThan(-0.01)
            }
          }
        }
      }
    }
  })

  test('turns and shears as the slice does', () => {
    for (const tex2mm of [SHEARED, TURNED]) {
      for (const layout of [
        { sliceType: SLICE_TYPE.SAGITTAL },
        { sliceType: SLICE_TYPE.AXIAL, isRadiological: true, rotation2D: 90 },
      ]) {
        const { model, tile, mvp } = cubeOf(tex2mm, layout)
        const pixels = (m: mat4, p: Triple) => {
          const { leftTopWidthHeight: ltwh } = tile as {
            leftTopWidthHeight: number[]
          }
          const a = vec3.transformMat4(vec3.create(), [0, 0, 0], m)
          const b = vec3.transformMat4(vec3.create(), p, m)
          return [(b[0] - a[0]) * ltwh[2], (b[1] - a[1]) * ltwh[3]]
        }
        const [slice] = sliceTileMatrices(model, tile, false)
        const scales = [
          [1, 0, 0],
          [0, 1, 0],
          [0, 0, 1],
        ].flatMap(([x, y, z]) => {
          const onSlice = pixels(slice, [x, y, z])
          const onCube = pixels(mvp, [x, -y, z])
          return [0, 1].flatMap((k) =>
            Math.abs(onSlice[k]) > 0.05 ? [onCube[k] / onSlice[k]] : [],
          )
        })
        expect(scales.length).toBeGreaterThan(1)
        for (const scale of scales) expect(scale / scales[0]).toBeCloseTo(1, 3)
      }
    }
  })

  test('shows a second face when the slice is tilted through its plane', () => {
    const layout = { sliceType: SLICE_TYPE.AXIAL }
    expect(seen(cubeOf(TURNED, layout).mvp)).toMatch(/^S[AP]$/)
    const world = { ...layout, sliceAlignment: 'world' }
    expect(seen(cubeOf(TURNED, world).mvp)).toBe('S')
  })

  test('has its own switch, and skips mosaics and small tiles', () => {
    const axial = { sliceType: SLICE_TYPE.AXIAL }
    expect(cubeOf(SHEARED, axial, false).mvp).toBeNull()
    expect(cubeOf(SHEARED, { mosaicString: 'A 0 10' }).mvp).toBeNull()
    const { model, tile } = cubeOf(SHEARED, axial)
    const small = { ...tile, leftTopWidthHeight: [0, 0, 300, 100] }
    expect(orientCubeMvp(model, small, 1, false)).toBeNull()
    // The same size in CSS pixels on a Retina screen
    const retina = { ...tile, leftTopWidthHeight: [0, 0, 600, 200] }
    expect(orientCubeMvp(model, retina, 2, false)).toBeNull()
    expect(orientCubeMvp(model, retina, 1, false)).not.toBeNull()
  })
})

test('the volume ray follows the framed camera down the voxel depth axis', () => {
  // obliqueRAS columns: unit voxel axes in mm, as calculateOblique builds them
  const obliqueRAS = mat4.create()
  for (let i = 0; i < 3; i++) {
    const edge = [0, 1, 2].map((r) => TURNED[4 * i + r])
    const length = Math.hypot(...edge)
    for (let r = 0; r < 3; r++) obliqueRAS[4 * i + r] = edge[r] / length
  }
  const model = modelOf(TURNED, { sliceType: SLICE_TYPE.MULTIPLANAR })
  model.volumes = [{ obliqueRAS }] as unknown as NVModel['volumes']
  for (const tile of tilesOf(model)) {
    const [h, v, d] = PLANE_AXES[tile.axCorSag]
    const [, , , rayDir] = sliceTileMatrices(model, tile, false)
    expect(Math.abs(rayDir[h])).toBeLessThan(1e-3)
    expect(Math.abs(rayDir[v])).toBeLessThan(1e-3)
    expect(Math.abs(rayDir[d])).toBeCloseTo(1, 5)
  }
})
