import { describe, expect, test } from 'bun:test'
import { mat4, vec3 } from 'gl-matrix'
import {
  intersectPlane,
  slicePlaneEquation,
  zoomPan2DAbout,
} from '@/math/NVTransforms'
import { LAYOUT_DEFAULTS, SLICE_TYPE } from '@/NVConstants'
import type NVModel from '@/NVModel'
import { sliceCompasses } from './NVSliceCompass'
import {
  fitSlicesFromModel,
  panToShow,
  type SliceTile,
  screenSlicePick,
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

test('edge letters show the nearest direction', () => {
  const labels = (tex2mm: mat4, sliceType: number) => {
    const [tile] = tilesOf(modelOf(tex2mm, { sliceType }))
    return sliceEdgeLabels(sliceType, WORLD, tile.frame)
  }
  for (const tex2mm of [SHEARED, TURNED]) {
    for (const plane of [0, 1, 2]) {
      expect(labels(tex2mm, plane)).toEqual(sliceEdgeLabels(plane, WORLD))
    }
  }
  // Past 45 degrees, the plane's usual letters are no longer the nearest
  const steep = grid([170, 0, 0], [0, 150, 200], [0, -200, 150])
  expect(labels(steep, SLICE_TYPE.SAGITTAL)).toEqual({
    left: 'I',
    right: 'S',
    top: 'P',
    bottom: 'A',
  })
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

describe('fully oblique framed tiles, under every view option', () => {
  // Every plane sheared and turned
  const OBLIQUE = grid(
    [143.5, 33.7, 27.7],
    [39.7, 201.9, -15],
    [-22, 29.9, 123.6],
  )
  const layouts: object[] = []
  for (const isRadiological of [false, true])
    for (const rotation2D of [0, 90])
      for (const isFlipped2DHorizontal of [false, true])
        for (const isFlipped2DVertical of [false, true])
          for (const isSagittalNoseLeft of [null, true])
            layouts.push({
              multiplanarType: 1,
              isRadiological,
              rotation2D,
              isFlipped2DHorizontal,
              isFlipped2DVertical,
              isSagittalNoseLeft,
            })
  const pans = [
    [0, 0, 0, 1],
    [19.9, -41.7, -28.1, 2.6],
  ]
  // [horizontal, vertical] tex fractions on the mid slice of each plane
  const onSlice = (plane: number, u: number, v: number): Triple =>
    plane === SLICE_TYPE.AXIAL
      ? [u, v, 0.5]
      : plane === SLICE_TYPE.CORONAL
        ? [u, 0.5, v]
        : [0.5, u, v]

  test('a pick lands on the point drawn under the cursor', () => {
    let picks = 0
    for (const layout of layouts) {
      for (const pan of pans) {
        const model = modelOf(OBLIQUE, layout, pan)
        // The mid slice of every plane
        Object.assign(model, { getSliceTexFrac: () => 0.5 })
        const tiles = fitSlicesFromModel(model, [900, 600], 0).screenSlices
        const sliceTiles = tiles.filter(
          (t) => t.axCorSag < SLICE_TYPE.MULTIPLANAR,
        )
        expect(sliceTiles.map((t) => t.axCorSag).sort()).toEqual([0, 1, 2])
        for (const tile of sliceTiles) {
          expect(tile.frame).toBeDefined()
          const [l, t, w, h] = tile.leftTopWidthHeight as number[]
          for (const [u, v] of [
            [0.3, 0.6],
            [0.8, 0.15],
          ]) {
            const mm = vec3.transformMat4(
              vec3.create(),
              onSlice(tile.axCorSag, u, v),
              OBLIQUE,
            )
            // Where the WebGL2 draw puts it, in canvas pixels
            const [x, y] = clip(model, tile, mm)
            if (Math.abs(x) > 1 || Math.abs(y) > 1) continue
            const hit = screenSlicePick(
              tiles,
              model,
              l + ((x + 1) / 2) * w,
              t + ((1 - y) / 2) * h,
              {
                isRender: false,
                sliceType: tile.axCorSag,
                normalizedX: 0,
                normalizedY: 0,
                tileIndex: tiles.indexOf(tile),
              },
            )
            if (!hit) throw new Error('pick missed the slice')
            for (let k = 0; k < 3; k++) expect(hit[k]).toBeCloseTo(mm[k], 3)
            picks++
          }
        }
      }
    }
    // Most points are on screen, so the loop checked something
    expect(picks).toBeGreaterThan(layouts.length * pans.length * 3)
  })

  test('panToShow and the zoom anchor hold', () => {
    const point = vec3.transformMat4(vec3.create(), [0.28, 0.31, 0.18], OBLIQUE)
    for (const layout of layouts) {
      for (const pan of pans) {
        const model = modelOf(OBLIQUE, layout, pan)
        const tiles = tilesOf(model)
        const shown = modelOf(OBLIQUE, layout, [
          ...panToShow(tiles, pan, point),
          pan[3],
        ])
        for (const tile of tiles) {
          const [x, y] = clip(shown, tile, point)
          expect(Math.abs(x)).toBeLessThan(1.001)
          expect(Math.abs(y)).toBeLessThan(1.001)
        }
        const before = tiles.map((tile) => clip(model, tile, point))
        const zoomed = modelOf(OBLIQUE, layout, [
          ...zoomPan2DAbout(pan, 4, point, ...zoomExtents(model, tiles)),
          4,
        ])
        tiles.forEach((tile, i) => {
          const [x, y] = clip(zoomed, tile, point)
          expect(x).toBeCloseTo(before[i][0], 4)
          expect(y).toBeCloseTo(before[i][1], 4)
        })
      }
    }
  })
})

describe('slice compasses', () => {
  const AXES: Record<string, Triple> = {
    R: [1, 0, 0],
    L: [-1, 0, 0],
    A: [0, 1, 0],
    P: [0, -1, 0],
    S: [0, 0, 1],
    I: [0, 0, -1],
  }

  /** The 2D tiles as a frame leaves them, and their compasses. */
  function drawn(tex2mm: mat4, layout = {}, size = 2, dpr = 1) {
    const model = modelOf(tex2mm, layout)
    model.ui.sliceCompassSize = size
    model.scene.pan2Dxyzmm = [10, 5, 0, 2]
    const tiles = tilesOf(model)
    for (const tile of tiles) {
      tile.mvpMatrix = sliceTileMatrices(model, tile, false)[0]
      const plane = slicePlaneEquation(tex2mm, tile.axCorSag, 0.5)
      tile.planeNormal = plane?.normal
      tile.planePoint = plane?.point
    }
    return { model, tiles, compasses: sliceCompasses(model, tiles, dpr, false) }
  }

  /** Where the compass puts a point relative to its center, in clip space. */
  const offset = (uniforms: Float32Array, p: ArrayLike<number>) =>
    [0, 1, 2].map(
      (r) =>
        uniforms[r] * p[0] + uniforms[4 + r] * p[1] + uniforms[8 + r] * p[2],
    )

  test('match the edge letters and the side the slice is seen from', () => {
    const straight = grid([170, 0, 0], [0, 256, 0], [0, 0, 256])
    const near = ['SI', 'PA', 'RL']
    for (const sliceType of [0, 1, 2]) {
      for (const isRadiological of [false, true]) {
        for (const rotation2D of [0, 90, 180, 270]) {
          for (const isFlipped2DHorizontal of [false, true]) {
            const { model, compasses } = drawn(straight, {
              sliceType,
              isRadiological,
              rotation2D,
              isFlipped2DHorizontal,
            })
            const { uniforms } = compasses[0]
            const at = (letter = '') => offset(uniforms, AXES[letter])
            // A flip shows the slice from behind
            const side = isRadiological !== isFlipped2DHorizontal ? 1 : 0
            expect(at(near[sliceType][side])[2]).toBeLessThan(-0.1)
            const edges = sliceEdgeLabels(sliceType, model.layout)
            expect(at(edges?.right)[0]).toBeGreaterThan(0.01)
            expect(at(edges?.top)[1]).toBeGreaterThan(0.01)
          }
        }
      }
    }
  })

  test('are cut where the slice hides them', () => {
    let hidden = 0
    for (const tex2mm of [SHEARED, TURNED]) {
      for (const sliceAlignment of ['world', 'image']) {
        for (const isRadiological of [false, true]) {
          const { tiles, compasses } = drawn(tex2mm, {
            sliceAlignment,
            isRadiological,
          })
          expect(compasses).toHaveLength(3)
          for (const [i, tile] of tiles.entries()) {
            const { mvpMatrix, planeNormal, planePoint } =
              tile as Required<SliceTile>
            const { uniforms } = compasses[i]
            for (const x of [-2, 0.5, 1]) {
              for (const y of [-1, 0.3, 2]) {
                for (const z of [-1, 0.2, 1]) {
                  const point = vec3.add(vec3.create(), planePoint, [x, y, z])
                  const clipPoint = vec3.transformMat4(
                    vec3.create(),
                    point,
                    mvpMatrix,
                  )
                  const behind = intersectPlane(
                    (clipPoint[0] + 1) / 2,
                    (1 - clipPoint[1]) / 2,
                    mvpMatrix,
                    planeNormal,
                    planePoint,
                  ) as Triple
                  const gap =
                    clipPoint[2] -
                    vec3.transformMat4(vec3.create(), behind, mvpMatrix)[2]
                  if (Math.abs(gap) < 1e-5) continue
                  const height = vec3.dot(uniforms.subarray(16, 19) as vec3, [
                    x,
                    y,
                    z,
                  ])
                  expect(height < 0).toBe(gap > 0)
                  if (gap > 0) hidden++
                }
              }
            }
          }
        }
      }
    }
    expect(hidden).toBeGreaterThan(100)
  })

  test('turn and shear as the slices do, at one size in pixels', () => {
    for (const tex2mm of [SHEARED, TURNED]) {
      for (const layout of [{}, { isRadiological: true, rotation2D: 90 }]) {
        const { tiles, compasses } = drawn(tex2mm, layout)
        const scales = tiles.flatMap((tile, i) => {
          const [, , w] = tile.leftTopWidthHeight as number[]
          const { mvpMatrix: m } = tile as Required<SliceTile>
          const { uniforms: u } = compasses[i]
          // Sphere radius in mm, which is the same on every axis
          const ratios = [0, 1, 4, 5, 8, 9].flatMap((k) =>
            Math.abs(m[k]) > 1e-4 ? [u[k] / m[k]] : [],
          )
          for (const r of ratios) expect(r / ratios[0]).toBeCloseTo(1, 3)
          const frame = tile.frame as NonNullable<SliceTile['frame']>
          // Pixels per mm along the screen's x axis
          const camera = mat4.multiply(mat4.create(), m, frame.toWorld)
          const perMM = (w / 2) * Math.hypot(camera[0], camera[4], camera[8])
          return [ratios[0] * perMM]
        })
        // The rings reach 1.35 sphere radii
        const { rect, uniforms } = compasses[0]
        const diameter = (((1 - uniforms[12]) * rect[2]) / 2 - 4) / 0.75
        for (const s of scales) expect((2.7 * s) / diameter).toBeCloseTo(1, 3)
      }
    }
  })

  test('keep their size as a letterboxed tile grows with zoom', () => {
    const narrow = grid([170, 0, 0], [0, 256, 0], [0, 0, 256])
    const diameters = [1, 3].map((zoom) => {
      const model = modelOf(
        narrow,
        { sliceType: 0, isSingleViewFillCanvas: false },
        [0, 0, 0, zoom],
      )
      model.ui.sliceCompassSize = 1
      const tiles = tilesOf(model)
      for (const tile of tiles) {
        tile.mvpMatrix = sliceTileMatrices(model, tile, false)[0]
        const plane = slicePlaneEquation(narrow, tile.axCorSag, 0.5)
        tile.planeNormal = plane?.normal
        tile.planePoint = plane?.point
      }
      const [{ rect, uniforms }] = sliceCompasses(model, tiles, 1, false)
      return {
        side: Math.min(...(tiles[0]?.leftTopWidthHeight?.slice(2) ?? [])),
        diameter: (((1 - uniforms[12]) * rect[2]) / 2 - 4) / 0.75,
      }
    })
    expect(diameters[1]?.side).toBeGreaterThan(diameters[0]?.side ?? 0)
    expect(diameters[1]?.diameter).toBeCloseTo(diameters[0]?.diameter ?? 0, 3)
  })

  test('are sized by the smallest tile that shows one', () => {
    const { model, tiles } = drawn(SHEARED)
    const [tile] = tiles
    const widthOf = (rects: number[][], size = 1, dpr = 1) => {
      model.ui.sliceCompassSize = size
      const compasses = sliceCompasses(
        model,
        rects.map(([w, h]) => ({ ...tile, leftTopWidthHeight: [0, 0, w, h] })),
        dpr,
        false,
      )
      // The center's distance from the right edge is 0.75 diameters + 4 CSS px
      return compasses.map(({ rect, uniforms }) =>
        Math.round((((1 - uniforms[12]) * rect[2]) / 2 - 4 * dpr) / 0.75),
      )
    }
    expect(widthOf([[900, 600]])).toEqual([30])
    expect(widthOf([[1200, 1000]], 2)).toEqual([80])
    expect(
      widthOf([
        [900, 600],
        [700, 1000],
        [300, 100],
      ]),
    ).toEqual([30, 30])
    expect(widthOf([[400, 300]], 1, 2)).toEqual([48])
    expect(widthOf([[200, 200]], 1, 2)).toEqual([])
    expect(widthOf([[200, 200]], 50)).toEqual([100])
    for (const none of [0, -1, Number.NaN])
      expect(widthOf([[900, 600]], none)).toEqual([])
    const mosaic = drawn(SHEARED, { mosaicString: 'A 0 10' })
    expect(mosaic.tiles.length).toBeGreaterThan(0)
    expect(mosaic.compasses).toEqual([])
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
