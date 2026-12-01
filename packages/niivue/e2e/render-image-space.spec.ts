import { registerScenes, type Scene } from './renderHarness'

// Reference images for sliceAlignment = 'image'. See renderHarness.ts for how
// scenes run and how to update the references.

const SCENES: Scene[] = [
  {
    // A sheared, anisotropic grid, like a gantry-tilted CT. Every tile is a
    // rectangle, all at the same scale.
    name: 'image-space-sheared',
    // The gray background shows each slice's outline.
    options: {
      sliceType: 3,
      showRender: 0,
      multiplanarType: 2,
      sliceAlignment: 'image',
      backgroundColor: [0.5, 0.5, 0.5, 1],
      // One-pixel lines can vanish where they fall between pixels
      crosshairWidth: 3,
      is3DCrosshairVisible: true,
    },
    setup: async ({ nv, p, check }) => {
      const c = (p.N - 1) / 2
      const rows = [
        [1, 0, 0],
        [0, 0.9, 0],
        [0, 0.4, 1.6],
      ]
      const affine = [
        ...rows.flatMap((r) => [...r, -c * (r[0] + r[1] + r[2])]),
        ...[0, 0, 0, 1],
      ]
      const dims: [number, number, number] = [p.N, p.N, p.N]
      const img = p.anatomyImg()
      await nv.loadVolumes([
        { url: p.nifti({ name: 'sheared.nii', dims, img, affine }) },
      ])
      await nv.loadMeshes([
        { url: p.sphereMesh(), color: [0, 1, 0, 1], shaderType: 'crosscut2' },
      ])
      nv.moveCrosshairInVox(3, -4, 2)
      const scales = nv.getScreenTiles().flatMap((tile) => {
        const [, , w, h] = tile.leftTopWidthHeight ?? []
        const { mnMM, mxMM } = tile.screen ?? {}
        if (!w || !h || !mnMM || !mxMM) return [Number.NaN]
        return [w / (mxMM[0] - mnMM[0]), h / (mxMM[1] - mnMM[1])]
      })
      check(
        scales.every((s) => Math.abs(s / scales[0] - 1) < 1e-4),
        `one scale in every tile: ${scales}`,
      )
    },
    steps: [
      {
        // Scrolling moves no tile's slice, and keeps the crosshair in place in
        // the tile being scrolled.
        name: 'scrolled',
        run: async ({ nv, view, check }) => {
          const onScreen = (axCorSag: number) => {
            const tile = nv
              .getScreenTiles()
              .find((t) => t.axCorSag === axCorSag)
            const m = tile?.mvpMatrix
            const [x, y, z] = nv.getCrosshairPos()
            return m
              ? [0, 1].map(
                  (r) => m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r],
                )
              : [Number.NaN, Number.NaN]
          }
          for (const [plane, step] of [
            [2, [5, 0, 0]],
            [1, [0, 5, 0]],
            [0, [0, 0, 5]],
          ] as [number, [number, number, number]][]) {
            const before = onScreen(plane)
            nv.moveCrosshairInVox(...step)
            view().render()
            const after = onScreen(plane)
            const moved = Math.hypot(after[0] - before[0], after[1] - before[1])
            check(moved < 1e-4, `plane ${plane}: crosshair moved ${moved}`)
          }
        },
      },
    ],
  },
  {
    // The frame composes with the display turns, flips and conventions. The
    // slice hides half of the world-aligned crosshair, which is drawn faintly.
    name: 'image-space-oblique',
    options: {
      sliceType: 2,
      sliceAlignment: 'image',
      backgroundColor: [0.5, 0.5, 0.5, 1],
      crosshairWidth: 3,
      is3DCrosshairVisible: true,
      isRadiological: true,
      rotation2D: 90,
      isFlipped2DVertical: true,
    },
    setup: async ({ nv, p }) => {
      await nv.loadVolumes([{ url: p.oblique() }])
      await nv.loadMeshes([
        { url: p.sphereMesh(), color: [0, 1, 0, 1], shaderType: 'crosscut2' },
      ])
      nv.moveCrosshairInVox(2, -3, 2)
    },
  },
  {
    // On an untilted grid the two alignments are the same picture.
    name: 'image-space-untilted',
    options: { sliceType: 3, showRender: 0 },
    setup: async ({ nv, p }) => {
      await nv.loadVolumes([{ url: p.anatomy() }])
      nv.moveCrosshairInVox(3, -4, 2)
    },
    steps: [
      {
        name: 'image',
        sameAs: 'image-space-untilted',
        run: async ({ nv, check }) => {
          nv.sliceAlignment = 'image'
          check(nv.sliceAlignment === 'image', 'sliceAlignment is set')
        },
      },
    ],
  },
  {
    // Compasses on 2D tiles: cut by the slices, and turned and sheared as they
    // are. In world space the slices do not face the camera. Large enough that
    // the edge-on rings are a few pixels wide.
    name: 'slice-compass',
    size: [480, 480],
    options: {
      sliceType: 3,
      showRender: 1,
      multiplanarType: 2,
      sliceAlignment: 'image',
      sliceCompassSize: 5,
    },
    setup: async ({ nv, p }) => {
      await nv.loadVolumes([{ url: p.oblique() }])
    },
    steps: [
      {
        name: 'radiological',
        run: async ({ nv }) => {
          nv.isRadiological = true
          nv.rotation2D = 90
        },
      },
      {
        name: 'world',
        run: async ({ nv }) => {
          nv.rotation2D = 0
          nv.sliceAlignment = 'world'
        },
      },
    ],
  },
]

registerScenes(SCENES)
