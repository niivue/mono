import type { Scene } from './renderHarness'

// The basic scenes of the reference-image render tier (render-reference.spec.ts):
// one per major render path, each on tiny synthetic data (the Phantoms in
// renderHarness.ts) on a fixed camera. See renderHarness.ts for how a scene
// runs; the other render-*.spec.ts files hold scenes for narrower features.

const overlaySetup: Scene['setup'] = async ({ nv, lib, p }) => {
  nv.sliceType = lib.SLICE_TYPE.AXIAL
  await nv.loadVolumes([
    { url: p.anatomy() },
    {
      url: p.stats(),
      colormap: 'warm',
      colormapNegative: 'winter',
      calMin: 1,
      calMax: 4,
    },
  ])
}

export const SCENES: Scene[] = [
  {
    name: 'axial',
    setup: async ({ nv, lib, p }) => {
      nv.sliceType = lib.SLICE_TYPE.AXIAL
      await nv.loadVolumes([{ url: p.anatomy() }])
    },
  },
  {
    name: 'coronal',
    setup: async ({ nv, lib, p }) => {
      nv.sliceType = lib.SLICE_TYPE.CORONAL
      await nv.loadVolumes([{ url: p.anatomy() }])
    },
  },
  {
    name: 'sagittal',
    setup: async ({ nv, lib, p }) => {
      nv.sliceType = lib.SLICE_TYPE.SAGITTAL
      await nv.loadVolumes([{ url: p.anatomy() }])
    },
  },
  {
    // 2x2 grid: three slices and the 3D render tile.
    name: 'multiplanar',
    setup: async ({ nv, lib, p }) => {
      nv.sliceType = lib.SLICE_TYPE.MULTIPLANAR
      nv.multiplanarType = lib.MULTIPLANAR_TYPE.GRID
      nv.showRender = lib.SHOW_RENDER.ALWAYS
      await nv.loadVolumes([{ url: p.anatomy() }])
    },
  },
  {
    name: 'crosshair',
    setup: async ({ nv, lib, p }) => {
      nv.sliceType = lib.SLICE_TYPE.AXIAL
      // The 2D crosshair is the same lit cylinder as the 3D one.
      nv.is3DCrosshairVisible = true
      nv.crosshairWidth = 2
      nv.crosshairColor = [0, 1, 0, 1]
      nv.crosshairGap = 0
      await nv.loadVolumes([{ url: p.anatomy() }])
      // Off-centre, so a crosshair drawn at the wrong position shows.
      nv.crosshairPos = [0.3, 0.65, 0.5]
    },
  },
  {
    name: 'render',
    setup: async ({ nv, lib, p }) => {
      nv.sliceType = lib.SLICE_TYPE.RENDER
      await nv.loadVolumes([{ url: p.anatomy(), calMin: 0, calMax: 255 }])
    },
  },
  {
    name: 'overlay',
    setup: overlaySetup,
    steps: [
      {
        name: 'nearest',
        run: async ({ nv }) => {
          nv.volumeIsNearestInterpolation = true
        },
      },
      {
        // NaN beside a voxel leaves its nearest value, not a hole.
        name: 'masked',
        run: async ({ nv }) => {
          const img = Float32Array.from(nv.volumes[1].img as Float32Array)
          for (let i = 0; i < img.length; i++) if (i % 16 > 10) img[i] = NaN
          nv.volumeIsNearestInterpolation = false
          await nv.updateVolumeData(1, img)
        },
      },
    ],
  },
  {
    // The same reslicing, one brick at a time.
    name: 'overlay-chunked',
    sameAs: 'overlay',
    options: { maxTextureDimension3D: 24 },
    setup: overlaySetup,
  },
  {
    // Beside a grid 0.04 voxels off, one weight is too small to use. The value
    // is large before scl_inter, so losing any of it would clear the overlay.
    name: 'overlay-constant',
    setup: async ({ nv, lib, p }) => {
      nv.sliceType = lib.SLICE_TYPE.AXIAL
      nv.volumeIsNearestInterpolation = true
      const at = (mm: number) => [1, 0, 0, mm, 0, 1, 0, mm, 0, 0, 1, mm]
      await nv.loadVolumes([
        {
          url: p.nifti({
            name: 'base.nii',
            dims: [8, 8, 8],
            img: new Uint8Array(512),
          }),
        },
        {
          url: p.nifti({
            name: 'constant.nii',
            dims: [16, 16, 16],
            datatype: 16,
            img: new Float32Array(4096).fill(32769),
            affine: [...at(-7.96), 0, 0, 0, 1],
          }),
          colormap: 'red',
          calMin: 32768,
          calMax: 32769,
        },
      ])
    },
    steps: [
      {
        name: 'smooth',
        sameAs: 'overlay-constant',
        run: async ({ nv }) => {
          nv.volumeIsNearestInterpolation = false
        },
      },
    ],
  },
  {
    // The only scene with text: the colorbar's tick labels.
    name: 'colorbar',
    setup: async ({ nv, lib, p }) => {
      nv.sliceType = lib.SLICE_TYPE.AXIAL
      nv.isColorbarVisible = true
      await nv.loadVolumes([
        { url: p.anatomy(), isColorbarVisible: false },
        { url: p.stats() },
      ])
      // Resize during the WebGPU LUT upload. The bar must fit its final bounds.
      nv.setBounds([0, 0, 0.5, 1])
      const update = nv.setVolume(1, { colormap: 'warm', calMin: 1, calMax: 4 })
      nv.clearBounds()
      await update
    },
  },
  {
    name: 'labels',
    setup: async ({ nv, lib, p }) => {
      nv.sliceType = lib.SLICE_TYPE.CORONAL
      nv.addColormap('e2eOctants', p.octantsColormap())
      await nv.loadVolumes([
        { url: p.anatomy() },
        { url: p.labels(), colormap: 'e2eOctants', opacity: 0.6 },
      ])
    },
  },
  {
    name: 'drawing',
    setup: async ({ nv, lib, p }) => {
      nv.sliceType = lib.SLICE_TYPE.AXIAL
      await nv.loadVolumes([{ url: p.anatomy() }])
      const ctx = nv.createExtensionContext()
      ctx.createEmptyDrawing()
      ctx.drawing?.update(p.drawingBitmap())
    },
  },
  {
    name: 'mesh',
    setup: async ({ nv, lib, p }) => {
      nv.sliceType = lib.SLICE_TYPE.RENDER
      await nv.loadMeshes([{ url: p.sphereMesh(), color: [0.9, 0.7, 0.3, 1] }])
    },
  },
  {
    name: 'mesh-layer',
    setup: async ({ nv, lib, p }) => {
      nv.sliceType = lib.SLICE_TYPE.RENDER
      await nv.loadMeshes([
        {
          url: p.sphereMesh(),
          layers: [
            {
              url: p.sphereLayer(),
              colormap: 'warm',
              colormapNegative: 'winter',
              calMin: 2,
              calMax: 12,
              opacity: 1,
            },
          ],
        },
      ])
    },
  },
]
