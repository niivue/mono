import { describe, expect, test } from 'bun:test'
import {
  fillRuns,
  lpsToVoxel,
  type Restyle,
  type RtLabels,
  rasterizeContours,
  rasterizeStructureSet,
  ringInside,
  startRtDrawing,
} from './rtDrawing'

// Axis-aligned square, LPS triplets on plane z.
const square = (x0: number, y0: number, x1: number, y1: number, z: number) => [
  x0,
  y0,
  z,
  x1,
  y0,
  z,
  x1,
  y1,
  z,
  x0,
  y1,
  z,
]
const apply = (m: number[], [x, y, z]: number[]) =>
  [0, 4, 8].map(
    (r) =>
      (m[r] as number) * (x as number) +
      (m[r + 1] as number) * (y as number) +
      (m[r + 2] as number) * (z as number) +
      (m[r + 3] as number),
  )
// Identity RAS-voxel grid in LPS: voxel (i,j,k) at LPS (-i,-j,k).
const identityLps = [-1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1, 0]

describe('lpsToVoxel', () => {
  test('flippedPermutedAffine_invertsVox2mm', () => {
    // RAS mm = (2k + 5, -0.5 i + 3, 3 j - 7): permuted, flipped, scaled.
    const vox2mm = ([i, j, k]: [number, number, number]) => [
      2 * k + 5,
      -0.5 * i + 3,
      3 * j - 7,
    ]
    const m = lpsToVoxel(vox2mm)
    expect(m).not.toBeNull()
    const [x, y, z] = vox2mm([4, 6, 9])
    const vox = apply(m as number[], [
      -(x as number),
      -(y as number),
      z as number,
    ])
    for (const [a, v] of vox.entries())
      expect(v).toBeCloseTo([4, 6, 9][a] as number, 9)
  })

  test('singular_isNull', () => {
    expect(lpsToVoxel(() => [0, 0, 0])).toBeNull()
  })
})

describe('rasterizeContours', () => {
  const dims = [20, 20, 5] as const

  test('ringWithHole_fillsEvenOddAtVoxelCentres', () => {
    const bitmap = new Uint8Array(20 * 20 * 5)
    // Outer covers centres 2..11 (10x10), hole covers 5..8 (4x4); LPS x,y = -voxel.
    const outer = square(-1.5, -1.5, -11.5, -11.5, 2)
    const hole = square(-4.5, -4.5, -8.5, -8.5, 2)
    const { count, centroid, runs } = rasterizeContours(dims, identityLps, [
      outer,
      hole,
    ])
    fillRuns(bitmap, runs, 3)
    expect(count).toBe(100 - 16)
    expect(centroid).toEqual([6.5, 6.5, 2])
    expect(bitmap[2 * 400 + 2 * 20 + 2]).toBe(3)
    expect(bitmap[2 * 400 + 6 * 20 + 6]).toBe(0)
    expect(bitmap.reduce((s, v) => s + (v ? 1 : 0), 0)).toBe(84)
  })

  test('sagittalContour_fillsTheXSlice', () => {
    const bitmap = new Uint8Array(20 * 20 * 5)
    // Constant x = voxel 7; y centres 1..3, z centres 1..2.
    const c = [-7, -0.5, 0.5, -7, -3.5, 0.5, -7, -3.5, 2.5, -7, -0.5, 2.5]
    const { count, runs } = rasterizeContours(dims, identityLps, [c])
    fillRuns(bitmap, runs, 1)
    expect(count).toBe(6)
    expect(bitmap[1 * 400 + 1 * 20 + 7]).toBe(1)
    expect(bitmap[2 * 400 + 3 * 20 + 7]).toBe(1)
  })

  // Review of #839: overlapping CLOSED_PLANAR rings union; XOR rings cancel.
  test('overlapping rings union unless CLOSEDPLANAR_XOR', () => {
    // Centres 2..5 and 4..7 on both axes: 16 + 16 - 4 shared.
    const a = square(-1.5, -1.5, -5.5, -5.5, 2)
    const b = square(-3.5, -3.5, -7.5, -7.5, 2)
    const shared = 2 * 400 + 4 * 20 + 4
    const bitmap = new Uint8Array(20 * 20 * 5)
    const union = rasterizeContours(dims, identityLps, [a, b])
    fillRuns(bitmap, union.runs, 1)
    expect(union.count).toBe(28)
    expect(bitmap[shared]).toBe(1)
    const xor = rasterizeContours(dims, identityLps, [a, b], true)
    expect(xor.count).toBe(24)
  })

  // Review of #839: a ring whose vertices sit in a U's arms but whose edges
  // cross its notch is not a hole.
  test('a ring bridging a concave notch unions', () => {
    const lps = (uv: number[]) => uv.flatMap((c, i) => (i % 2 ? [-c, 2] : [-c]))
    const bitmap = new Uint8Array(20 * 20 * 5)
    const { runs } = rasterizeContours(dims, identityLps, [
      lps([
        0.5, 0.5, 10.5, 0.5, 10.5, 10.5, 7.5, 10.5, 7.5, 3.5, 3.5, 3.5, 3.5,
        10.5, 0.5, 10.5,
      ]),
      lps([1.5, 6.5, 9.5, 6.5, 9.5, 8.5, 1.5, 8.5]),
    ])
    fillRuns(bitmap, runs, 1)
    expect(bitmap[2 * 400 + 7 * 20 + 5]).toBe(1)
    expect(bitmap[2 * 400 + 7 * 20 + 2]).toBe(1)
  })

  // Review of #839: the same bar where the notch walls have vertices at its rows.
  test('a ring bridging a notch through wall vertices unions', () => {
    const lps = (uv: number[]) => uv.flatMap((c, i) => (i % 2 ? [-c, 2] : [-c]))
    const bitmap = new Uint8Array(20 * 20 * 5)
    const { runs } = rasterizeContours(dims, identityLps, [
      lps([
        0.5, 0.5, 10.5, 0.5, 10.5, 10.5, 7.5, 10.5, 7.5, 8.5, 7.5, 6.5, 7.5,
        3.5, 3.5, 3.5, 3.5, 6.5, 3.5, 8.5, 3.5, 10.5, 0.5, 10.5,
      ]),
      lps([1.5, 6.5, 9.5, 6.5, 9.5, 8.5, 1.5, 8.5]),
    ])
    fillRuns(bitmap, runs, 1)
    expect(bitmap[2 * 400 + 7 * 20 + 5]).toBe(1)
    expect(bitmap[2 * 400 + 7 * 20 + 2]).toBe(1)
  })

  test('a nested ring sharing an edge with its outer is a hole', () => {
    const { count } = rasterizeContours(dims, identityLps, [
      square(-1.5, -1.5, -11.5, -11.5, 2),
      square(-1.5, -4.5, -5.5, -8.5, 2),
    ])
    expect(count).toBe(100 - 16)
  })

  // Review of #839: a steep oblique ring spans less along z than along x but
  // faces x; slicing across z would flatten it to nothing.
  test('a steep oblique ring slices across the axis it faces', () => {
    const bitmap = new Uint8Array(20 * 20 * 5)
    const ring = [
      [1, 0.9],
      [9, 0.9],
      [9, 2.1],
      [1, 2.1],
    ].flatMap(([y, z]) => [
      -(2 + 0.2 * (y as number)),
      -(y as number),
      z as number,
    ])
    const { runs, count } = rasterizeContours(dims, identityLps, [ring])
    fillRuns(bitmap, runs, 1)
    expect(count).toBeGreaterThan(0)
    expect(bitmap[1 * 400 + 5 * 20 + 3]).toBe(1)
  })

  test('an island inside a hole fills', () => {
    const { count } = rasterizeContours(dims, identityLps, [
      square(-1.5, -1.5, -11.5, -11.5, 2),
      square(-3.5, -3.5, -9.5, -9.5, 2),
      square(-5.5, -5.5, -7.5, -7.5, 2),
    ])
    expect(count).toBe(100 - 36 + 4)
  })

  test('offGridSlice_isSkipped', () => {
    const { count } = rasterizeContours(dims, identityLps, [
      square(-1, -1, -3, -3, 9),
    ])
    expect(count).toBe(0)
  })
})

describe('rasterizeStructureSet', () => {
  const pts = (flat: number[]) =>
    Array.from({ length: flat.length / 3 }, (_, i) => ({
      x: flat[i * 3] as number,
      y: flat[i * 3 + 1] as number,
      z: flat[i * 3 + 2] as number,
    }))

  test('nestedRoi_drawnOverLargerAndKeepsOwnStats', () => {
    const bitmap = new Uint8Array(20 * 20 * 5)
    const { segments, stats, draw } = rasterizeStructureSet(
      [20, 20, 5],
      identityLps,
      [
        {
          ROIName: 'GTV',
          colorArray: [255, 0, 0],
          contourPoints: [
            {
              type: 'CLOSED_PLANAR',
              points: pts(square(-4.5, -4.5, -6.5, -6.5, 1)),
            },
          ],
        },
        { ROIName: 'empty', contourPoints: [] },
        {
          ROIName: 'BODY',
          colorArray: [0, 255, 0],
          contourPoints: [
            {
              type: 'CLOSED_PLANAR',
              points: pts(square(-0.5, -0.5, -9.5, -9.5, 1)),
            },
            { type: 'POINT', points: pts([-1, -1, 1]) },
          ],
        },
      ],
    )
    const showOnly = draw(bitmap)
    expect(segments).toEqual([
      { value: 1, label: 'GTV', rgb: [255, 0, 0] },
      { value: 2, label: 'BODY', rgb: [0, 255, 0] },
    ])
    expect(stats.get(1)?.count).toBe(4)
    expect(stats.get(2)?.count).toBe(81)
    expect(bitmap[400 + 5 * 20 + 5]).toBe(1)
    expect(bitmap[400 + 2 * 20 + 2]).toBe(2)
    // Hiding the nested ROI uncovers the larger one beneath it.
    showOnly(new Set([2]))
    expect(bitmap[400 + 5 * 20 + 5]).toBe(2)
  })

  // Review of #839: empty ROIs must not use up the 255 labels.
  test('a closed ROI after 255 empty ones is still drawn', () => {
    const empty = { ROIName: 'empty', contourPoints: [] }
    const { segments } = rasterizeStructureSet([20, 20, 5], identityLps, [
      ...Array.from({ length: 255 }, () => empty),
      {
        ROIName: 'target',
        contourPoints: [
          {
            type: 'CLOSED_PLANAR',
            points: pts(square(-0.5, -0.5, -9.5, -9.5, 1)),
          },
        ],
      },
    ])
    expect(segments.map((s) => s.label)).toEqual(['target'])
  })

  test('ROIs past the 255th are reported as left out', () => {
    const roi = {
      ROIName: 'r',
      contourPoints: [
        {
          type: 'CLOSED_PLANAR',
          points: pts(square(-0.5, -0.5, -9.5, -9.5, 1)),
        },
      ],
    }
    const at = (n: number) =>
      rasterizeStructureSet([20, 20, 5], identityLps, Array(n).fill(roi))
        .truncated
    const trailingEmpty = rasterizeStructureSet([20, 20, 5], identityLps, [
      ...Array(255).fill(roi),
      { ROIName: 'empty', contourPoints: [] },
    ]).truncated
    expect([at(255), at(256), trailingEmpty]).toEqual([false, true, false])
  })

  // Review of #839: a contour on the tilted plane z = y/2 crosses voxel
  // slices 1 to 4; each voxel lands on the slice nearest the plane.
  test('a tilted contour fills the slices its plane crosses', () => {
    const { runs, count } = rasterizeContours(
      [12, 12, 8],
      [-1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1, 0],
      [[-1, -1, 0.5, -9, -1, 0.5, -9, -9, 4.5, -1, -9, 4.5]],
    )
    const bitmap = new Uint8Array(12 * 12 * 8)
    fillRuns(bitmap, runs, 1)
    expect(count).toBe(64)
    expect(bitmap[1 * 144 + 2 * 12 + 5]).toBe(1)
    expect(bitmap[3 * 144 + 6 * 12 + 5]).toBe(1)
    expect(bitmap[3 * 144 + 2 * 12 + 5]).toBe(0)
  })

  // Review of #839: a hole on the same tilted plane groups with its outer
  // ring though their midpoints round to different slices.
  test('a coplanar tilted hole stays empty', () => {
    const { runs } = rasterizeContours(
      [12, 12, 8],
      [-1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1, 0],
      [
        [-1, -1, 0.5, -9, -1, 0.5, -9, -9, 4.5, -1, -9, 4.5],
        [-3, -2, 1, -3, -4, 2, -6, -4, 2, -6, -2, 1],
      ],
    )
    const bitmap = new Uint8Array(12 * 12 * 8)
    fillRuns(bitmap, runs, 1)
    expect(bitmap[2 * 144 + 3 * 12 + 4]).toBe(0)
    expect(bitmap[3 * 144 + 6 * 12 + 5]).toBe(1)
  })

  // Review of #839: a hole small enough to sit on one slice is still on its
  // outer ring's tilted plane, so it cuts a hole rather than filling.
  test('a one-slice hole on a tilted plane stays empty', () => {
    const { runs } = rasterizeContours(
      [30, 30, 5],
      [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0],
      [
        [1, 1, 0.1, 20, 1, 0.1, 20, 20, 2, 1, 20, 2],
        [5, 5, 0.5, 10, 5, 0.5, 10, 9, 0.9, 5, 9, 0.9],
      ],
    )
    const bitmap = new Uint8Array(30 * 30 * 5)
    fillRuns(bitmap, runs, 1)
    expect(bitmap[900 + 7 * 30 + 7]).toBe(0)
    expect(bitmap[900 + 14 * 30 + 15]).toBe(1)
  })

  // Review of #839: a hole whose slope is too small to measure still lies on its
  // outer ring's plane, so it cuts a hole rather than filling on its own slice.
  test('a hole too flat to measure on a tilted plane stays empty', () => {
    const z = (x: number) => 0.45 + 0.0004 * x
    const ring = (x0: number, x1: number, y0: number, y1: number) => [
      x0,
      y0,
      z(x0),
      x1,
      y0,
      z(x1),
      x1,
      y1,
      z(x1),
      x0,
      y1,
      z(x0),
    ]
    const { runs } = rasterizeContours(
      [302, 30, 3],
      [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0],
      [ring(1, 300, 1, 20), ring(50, 80, 5, 10)],
    )
    const bitmap = new Uint8Array(302 * 30 * 3)
    fillRuns(bitmap, runs, 1)
    expect(bitmap[65 + 7 * 302]).toBe(0)
    expect(bitmap[20 + 15 * 302]).toBe(1)
  })

  // Review of #839: the plane crosses slice 0 though its midpoint is below it.
  test('a tilted contour with an off-volume midpoint still fills', () => {
    const { count } = rasterizeContours(
      [12, 12, 8],
      [-1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1, 0],
      [[-1, -1, -3.5, -1, -9, 0.5, -9, -9, 0.5, -9, -1, -3.5]],
    )
    expect(count).toBeGreaterThan(0)
  })

  // Review of #839: DICOM's CLOSEDPLANAR_XOR contours combine by
  // exclusive-or; an inner one cuts a hole.
  test('fills CLOSEDPLANAR_XOR contours by exclusive-or', () => {
    const bitmap = new Uint8Array(20 * 20 * 5)
    const { stats, draw } = rasterizeStructureSet([20, 20, 5], identityLps, [
      {
        ROIName: 'ring',
        contourPoints: [
          {
            type: 'CLOSEDPLANAR_XOR',
            points: pts(square(-0.5, -0.5, -9.5, -9.5, 1)),
          },
          {
            type: 'CLOSEDPLANAR_XOR',
            points: pts(square(-3.5, -3.5, -6.5, -6.5, 1)),
          },
        ],
      },
    ])
    draw(bitmap)
    expect(stats.get(1)?.count).toBe(81 - 9)
    expect(bitmap[400 + 2 * 20 + 2]).toBe(1)
    expect(bitmap[400 + 5 * 20 + 5]).toBe(0)
  })
})

describe('startRtDrawing', () => {
  // Review of #839: cleanup closes only the drawing it installed.
  test('cleanup leaves a drawing installed after the RT one', async () => {
    const nv = {
      volumes: [{ dimsRAS: [3, 5, 5, 2] }],
      vox2mm: ([i, j, k]: [number, number, number]) => [i, j, k],
      drawingVolume: null as { img: Uint8Array } | null,
      createEmptyDrawing() {
        this.drawingVolume = { img: new Uint8Array(50) }
      },
      closeDrawing() {
        this.drawingVolume = null
      },
      refreshDrawing() {},
      addColormap: (name: string) => name,
      drawColormap: '',
      drawIsEnabled: false,
      drawOpacity: 0,
      drawRimOpacity: 0,
      drawRimWidth: 1,
      addEventListener() {},
      removeEventListener() {},
    }
    const rt = {
      displaySetInstanceUID: 'rt',
      Modality: 'RTSTRUCT',
      async load() {},
      structureSet: {
        ROIContours: [
          {
            ROIName: 'roi',
            contourPoints: [
              {
                type: 'CLOSED_PLANAR',
                points: [
                  { x: -1, y: -1, z: 1 },
                  { x: -3, y: -1, z: 1 },
                  { x: -3, y: -3, z: 1 },
                  { x: -1, y: -3, z: 1 },
                ],
              },
            ],
          },
        ],
      },
    }
    let stop = () => {}
    await new Promise<void>((resolve) => {
      stop = startRtDrawing(nv as never, rt, {
        setNote: () => {},
        whenBase: Promise.resolve(true),
        onShown: () => {
          resolve()
          return () => {}
        },
      })
    })
    const replacement = { img: new Uint8Array(50) }
    nv.drawingVolume = replacement
    stop()
    expect(nv.drawingVolume).toBe(replacement)
    nv.createEmptyDrawing()
    const again = startRtDrawing(nv as never, rt, {
      setNote: () => {},
      whenBase: Promise.resolve(true),
    })
    await new Promise((r) => setTimeout(r, 0))
    again()
    expect(nv.drawingVolume).toBeNull()
  })

  // Review of #839: replacing the RT drawing puts the prior style back, but
  // never over a style the user set.
  const square4 = [
    { x: -1, y: -1, z: 1 },
    { x: -3, y: -1, z: 1 },
    { x: -3, y: -3, z: 1 },
    { x: -1, y: -3, z: 1 },
  ]
  function styleRig(contourType = 'CLOSED_PLANAR') {
    let onChanged = () => {}
    const nv = {
      volumes: [{ dimsRAS: [3, 5, 5, 2] }],
      vox2mm: ([i, j, k]: [number, number, number]) => [i, j, k],
      drawingVolume: null as { img: Uint8Array } | null,
      createEmptyDrawing() {
        this.drawingVolume = { img: new Uint8Array(50) }
        onChanged()
      },
      closeDrawing() {
        this.drawingVolume = null
        onChanged()
      },
      refreshDrawing() {},
      addColormap: (name: string) => name,
      drawColormap: 'gray',
      drawIsEnabled: false,
      drawOpacity: 0.8,
      drawRimOpacity: -1,
      drawRimWidth: 1,
      drawingGeneration: 0,
      addEventListener: (_: string, f: () => void) => {
        onChanged = f
      },
      removeEventListener: () => {
        onChanged = () => {}
      },
    }
    const rt = {
      displaySetInstanceUID: 'rt',
      Modality: 'RTSTRUCT',
      async load() {},
      structureSet: {
        ROIContours: [
          {
            ROIName: 'roi',
            contourPoints: [{ type: contourType, points: square4 }],
          },
        ],
      },
    }
    return { nv, rt }
  }
  async function showWithPanel(nv: unknown, rt: unknown) {
    let restyle: Restyle = (write) => write()
    await new Promise<void>((resolve) => {
      startRtDrawing(nv as never, rt as never, {
        setNote: () => {},
        whenBase: Promise.resolve(true),
        onShown: (_segments, _labels, r) => {
          restyle = r
          resolve()
          return () => {}
        },
      })
    })
    return restyle
  }

  test('a replacement drawing gets the prior style back', async () => {
    const { nv, rt } = styleRig()
    const restyle = await showWithPanel(nv, rt)
    // The seg panel restyles the drawing it lists.
    restyle(() => {
      nv.drawColormap = 'seg-panel-pane'
      nv.drawOpacity = 0.4
    })
    nv.createEmptyDrawing()
    expect(nv.drawColormap).toBe('gray')
    expect(nv.drawOpacity).toBe(0.8)
    expect(nv.drawRimOpacity).toBe(-1)
  })

  test("a user's style survives replacement", async () => {
    const { nv, rt } = styleRig()
    await showWithPanel(nv, rt)
    nv.drawColormap = 'user-hot'
    nv.createEmptyDrawing()
    expect(nv.drawColormap).toBe('user-hot')
  })

  test("an unchanged panel sync does not claim the user's style", async () => {
    const { nv, rt } = styleRig()
    const restyle = await showWithPanel(nv, rt)
    nv.drawColormap = 'user-hot'
    // An unrelated panel event: the style key is unchanged, so it writes nothing.
    restyle(() => {})
    nv.createEmptyDrawing()
    expect(nv.drawColormap).toBe('user-hot')
    expect(nv.drawOpacity).toBe(0.8)
  })

  // Review of #839: nothing to show keeps the drawing (and its undo history).
  test('a structure set with no closed contours keeps the drawing', async () => {
    const { nv, rt } = styleRig('POINT')
    const mine = { img: Uint8Array.from([7]) }
    nv.drawingVolume = mine
    let note = ''
    startRtDrawing(nv as never, rt as never, {
      setNote: (m) => {
        note = m
      },
      whenBase: Promise.resolve(true),
    })
    await new Promise((r) => setTimeout(r, 0))
    expect(note).toContain('no closed contours')
    expect(nv.drawingVolume).toBe(mine)
  })

  test('a base without an orientation says why nothing shows', async () => {
    const { nv, rt } = styleRig()
    nv.volumes = [{} as never]
    let note = ''
    startRtDrawing(nv as never, rt as never, {
      setNote: (m) => {
        note = m
      },
      whenBase: Promise.resolve(true),
    })
    await new Promise((r) => setTimeout(r, 0))
    expect(note).toContain('orientation')
  })

  // Review of #839: a drawing made while the structure set loads is kept.
  test('a drawing made during the load is not replaced', async () => {
    let finishLoad = () => {}
    const loading = new Promise<void>((r) => {
      finishLoad = r
    })
    const nv = {
      volumes: [{ dimsRAS: [3, 5, 5, 2] }],
      vox2mm: ([i, j, k]: [number, number, number]) => [i, j, k],
      drawingGeneration: 0,
      drawingVolume: null as { img: Uint8Array } | null,
      createEmptyDrawing() {
        this.drawingGeneration++
        this.drawingVolume = { img: new Uint8Array(50) }
      },
      refreshDrawing() {},
      addColormap: (name: string) => name,
    }
    const rt = {
      displaySetInstanceUID: 'rt',
      Modality: 'RTSTRUCT',
      load: () => loading,
      structureSet: {
        ROIContours: [
          {
            ROIName: 'roi',
            contourPoints: [
              {
                type: 'CLOSED_PLANAR',
                points: [
                  { x: -1, y: -1, z: 1 },
                  { x: -3, y: -1, z: 1 },
                  { x: -3, y: -3, z: 1 },
                  { x: -1, y: -3, z: 1 },
                ],
              },
            ],
          },
        ],
      },
    }
    let shown = false
    startRtDrawing(nv as never, rt, {
      setNote: () => {},
      whenBase: Promise.resolve(true),
      onShown: () => {
        shown = true
        return () => {}
      },
    })
    nv.createEmptyDrawing()
    const mine = nv.drawingVolume
    finishLoad()
    await new Promise((r) => setTimeout(r, 0))
    expect(shown).toBe(false)
    expect(nv.drawingVolume).toBe(mine)
  })

  test('loadsStructureSet_fillsDrawingAndListsRois', async () => {
    const img = new Uint8Array(20 * 20 * 5)
    const nv = {
      volumes: [{ dimsRAS: [3, 20, 20, 5] }],
      vox2mm: ([i, j, k]: [number, number, number]) => [i, j, k],
      drawingVolume: null as { img: Uint8Array } | null,
      createEmptyDrawing() {
        this.drawingVolume = { img }
        this.drawIsEnabled = true
      },
      closeDrawing() {
        this.drawingVolume = null
      },
      refreshDrawing() {},
      addColormap: (name: string) => name,
      drawColormap: '',
      drawIsEnabled: false,
      drawOpacity: 0,
      drawRimOpacity: 0,
      drawRimWidth: 1,
      addEventListener() {},
      removeEventListener() {},
    }
    let loadedWith: unknown
    const rt = {
      displaySetInstanceUID: 'rt',
      Modality: 'RTSTRUCT',
      structureSet: undefined as unknown,
      async load(o: unknown) {
        loadedWith = o
        this.structureSet = {
          ROIContours: [
            {
              ROIName: 'GTV',
              contourPoints: [
                {
                  type: 'CLOSED_PLANAR',
                  points: [
                    { x: -1.5, y: -1.5, z: 2 },
                    { x: -3.5, y: -1.5, z: 2 },
                    { x: -3.5, y: -3.5, z: 2 },
                    { x: -1.5, y: -3.5, z: 2 },
                  ],
                },
              ],
            },
          ],
        }
      },
    }
    const shown = new Promise<RtLabels>((resolve) => {
      startRtDrawing(nv as never, rt, {
        setNote: () => {},
        whenBase: Promise.resolve(true),
        onShown: (_segments, labels) => {
          resolve(labels)
          return () => {}
        },
      })
    })
    const labels = await shown
    expect(labels.stats.get(1)?.count).toBe(4)
    expect(loadedWith).toEqual({
      headers: undefined,
      createSegmentation: false,
    })
    expect(nv.drawIsEnabled).toBe(false)
    expect(nv.drawColormap).toBe('rt-rt')
    expect(img[2 * 400 + 2 * 20 + 2]).toBe(1)
    labels.showOnly(new Set())
    expect(img[2 * 400 + 2 * 20 + 2]).toBe(0)
  })
})

describe('ringInside', () => {
  const flat = (pts: [number, number][]) =>
    Float64Array.from(pts.flatMap(([x, y]) => [x, y, 0]))

  test('handles holes, touching/collinear edges, and concave bay crossings', () => {
    const outer = flat([
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ])
    const inner = flat([
      [2, 2],
      [8, 2],
      [8, 8],
      [2, 8],
    ])
    const touchIn = flat([
      [0, 0],
      [5, 2],
      [2, 5],
    ])
    const sharedIn = flat([
      [2, 0],
      [8, 0],
      [8, 5],
      [2, 5],
    ])
    const sharedOut = flat([
      [2, 0],
      [8, 0],
      [8, -5],
      [2, -5],
    ])
    const concaveC = flat([
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
      [0, 8],
      [8, 8],
      [8, 2],
      [0, 2],
    ])
    const crossesBay = flat([
      [1, 1],
      [9, 1],
      [9, 9],
      [1, 9],
    ])
    const fitsInC = flat([
      [0.5, 0.5],
      [9.5, 0.5],
      [9.5, 9.5],
      [0.5, 9.5],
      [0.5, 8.5],
      [8.5, 8.5],
      [8.5, 1.5],
      [0.5, 1.5],
    ])
    expect(ringInside(inner, outer, 0, 1)).toBe(true)
    expect(ringInside(outer, inner, 0, 1)).toBe(false)
    expect(ringInside(outer, outer, 0, 1)).toBe(false)
    expect(ringInside(touchIn, outer, 0, 1)).toBe(true)
    expect(ringInside(sharedIn, outer, 0, 1)).toBe(true)
    expect(ringInside(sharedOut, outer, 0, 1)).toBe(false)
    expect(ringInside(crossesBay, concaveC, 0, 1)).toBe(false)
    expect(ringInside(fitsInC, concaveC, 0, 1)).toBe(true)
    // Repeated vertex on enclosing ring must not falsely classify a disjoint bay rectangle as inside
    const concaveDup = flat([
      [0, 0],
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
      [0, 8],
      [8, 8],
      [8, 2],
      [0, 2],
    ])
    const bayRect = flat([
      [2, 3],
      [6, 3],
      [6, 7],
      [2, 7],
    ])
    expect(ringInside(bayRect, concaveDup, 0, 1)).toBe(false)
    // Near-touching hole within onRing's edge-length tolerance stays a hole in rasterization
    const nearHole = flat([
      [-5e-9, 2],
      [5, 2],
      [5, 8],
      [-5e-9, 8],
    ])
    expect(ringInside(nearHole, outer, 0, 1)).toBe(true)
    const id = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]
    expect(
      rasterizeContours([12, 12, 1], id, [outer, nearHole], false).count,
    ).toBe(70)
    // Consecutive boundary segments of different lengths: inner edge crossing
    // from tolerant long segment to strict short segment stays outside (110 voxels)
    const splitOuter = flat([
      [0, 0],
      [10, 0],
      [11, 0],
      [11, 10],
      [0, 10],
    ])
    const overlapInner = flat([
      [6, -6e-9],
      [10.5, -6e-9],
      [10.5, 8],
      [6, 8],
    ])
    expect(ringInside(overlapInner, splitOuter, 0, 1)).toBe(false)
    expect(
      rasterizeContours([12, 12, 1], id, [splitOuter, overlapInner], false)
        .count,
    ).toBe(110)
  })
})
