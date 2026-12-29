import { registerScenes, type Scene } from './renderHarness'

// Reference images for VOLUME_RENDER_MODE.CINEMATIC. Its sampling is seeded
// per pixel and frame, so a fixed `maxFrames` refines to the same picture on
// every run, and the harness waits for every tile to reach it. Its settings
// (merge, document round trip) are tested in src/loadDocument.roundtrip.test.ts.
// See renderHarness.ts for how scenes run and how to update the references.

const RENDER = 4
const CINEMATIC = 3

// Warnings and page errors a scene collects; the shared page's reset deletes it.
type Stash = { __e2e: { warnings: string[]; errors: string[] } }

const SCENES: Scene[] = [
  {
    // Both backends draw CINEMATIC (not a COMPOSITE stand-in), refine to
    // maxFrames and stop, and free everything when the mode is left.
    name: 'cinematic',
    options: {
      sliceType: RENDER,
      volumeRenderMode: CINEMATIC,
      volumeCinematic: { maxFrames: 8 },
    },
    setup: async ({ nv, view, p, check, settle }) => {
      // Regression: a band-pass TF whose opaque band sits strictly between two
      // transparent voxel intensities (0 and 255) must not be erased or dimmed
      // by empty-space skipping on even (Y=16) or odd (Y=61 of 65) axes.
      const origOpts = { ...nv.volumeCinematic }
      const origAz = nv.azimuth
      const origEl = nv.elevation
      const centerMean = async (isDeferredLighting: boolean) => {
        nv.volumeCinematic = {
          ambient: 1,
          shadow: 0,
          ao: 0,
          stepVoxels: 0.25,
          maxFrames: 2,
          isDeferredLighting,
        }
        await settle()
        const img = nv.getCanvasImage()
        if (!img) return 0
        const cx = Math.floor(img.width / 2)
        const cy = Math.floor(img.height / 2)
        let sum = 0
        let count = 0
        for (let y = cy - 8; y < cy + 8; y++) {
          for (let x = cx - 8; x < cx + 8; x++) {
            const o = 4 * (y * img.width + x)
            sum += (img.data[o] + img.data[o + 1] + img.data[o + 2]) / 3
            count++
          }
        }
        return sum / Math.max(count, 1)
      }
      const checkBandPass = async (
        name: string,
        dims: [number, number, number],
        splitY: number,
        band: [number, number],
        azimuth: number,
        minMean: number,
      ) => {
        nv.addColormap(name, {
          R: [0, 0, 255, 255, 0, 0],
          G: [0, 0, 255, 255, 0, 0],
          B: [0, 0, 255, 255, 0, 0],
          A: [0, 0, 255, 255, 0, 0],
          I: [0, band[0] - 1, band[0], band[1], band[1] + 1, 255],
        })
        const [nx, ny, nz] = dims
        const split = new Uint8Array(nx * ny * nz)
        for (let z = 0; z < nz; z++)
          for (let y = splitY; y < ny; y++)
            for (let x = 0; x < nx; x++) split[x + nx * (y + ny * z)] = 255
        await nv.loadVolumes([
          {
            url: p.nifti({ name: `${name}.nii`, dims, img: split }),
            colormap: name,
            calMin: 0,
            calMax: 255,
          },
        ])
        nv.azimuth = azimuth
        nv.elevation = 0
        const meanExact = await centerMean(false)
        const meanDeferred = await centerMean(true)
        check(
          meanExact > minMean,
          `${name} exact center mean ${meanExact.toFixed(1)}`,
        )
        check(
          meanDeferred > minMean,
          `${name} deferred center mean ${meanDeferred.toFixed(1)}`,
        )
      }
      await checkBandPass(
        'cinematic_bp_even',
        [32, 32, 32],
        16,
        [13, 76],
        10,
        200,
      )
      await checkBandPass(
        'cinematic_bp_odd',
        [32, 65, 32],
        61,
        [178, 242],
        162,
        218,
      )
      nv.azimuth = origAz
      nv.elevation = origEl
      nv.volumeCinematic = origOpts
      await nv.loadVolumes([{ url: p.anatomy(), calMin: 0, calMax: 255 }])
      await settle()
      const cine = view().cinematicRenderer
      const frames = [...cine.tiles.values()].map((t) => t.frame)
      check(frames.length === 1 && frames[0] === 8, `frames ${frames}`)
      // Converged: the self-driven loop schedules nothing more.
      const v = view()
      const render = v.render
      let renders = 0
      v.render = () => {
        renders++
        render.call(v)
      }
      for (let i = 0; i < 5; i++)
        await new Promise((r) => requestAnimationFrame(r))
      v.render = render
      check(renders === 0, `${renders} renders after convergence`)
    },
    steps: [
      {
        name: 'composite',
        run: async ({ nv, view, lib, check, settle }) => {
          nv.volumeRenderMode = lib.VOLUME_RENDER_MODE.COMPOSITE
          await settle()
          const cine = view().cinematicRenderer as unknown as {
            isReady: boolean
            tiles: Map<unknown, unknown>
          }
          check(cine.isReady, 'renderer still ready')
          check(cine.tiles.size === 0, `${cine.tiles.size} tiles left`)
        },
      },
    ],
  },
  {
    // Statistical overlays use the standard controls: thresholds, negative
    // colormap, opacity, visibility, colormaps, affine, data, clip planes.
    // The anatomy is transparent, so the statistics are volumes in their own
    // right, on a different grid (8^3 at 2 mm) from the base.
    name: 'cinematic-stats',
    options: {
      sliceType: RENDER,
      volumeRenderMode: CINEMATIC,
      volumeCinematic: { maxFrames: 2 },
      azimuth: 180,
      elevation: 0,
    },
    setup: async ({ nv, p }) => {
      const errors: string[] = []
      addEventListener('error', (e) => errors.push(e.message))
      ;(globalThis as unknown as Stash).__e2e = { warnings: [], errors }
      nv.addColormap('cinematic_empty', {
        R: [0, 0],
        G: [0, 0],
        B: [0, 0],
        A: [0, 0],
      })
      const values = new Float32Array(8 ** 3).fill(2)
      for (let z = 2; z < 6; z++)
        for (let y = 2; y < 6; y++)
          for (let x = 2; x < 6; x++)
            values[x + 8 * (y + 8 * z)] = x < 4 ? 4 : -4
      await nv.loadVolumes([
        {
          url: p.nifti({
            name: 'base.nii',
            dims: [16, 16, 16],
            img: new Uint8Array(16 ** 3).fill(100),
          }),
          colormap: 'cinematic_empty',
          calMin: 0,
          calMax: 255,
        },
        {
          url: p.nifti({
            name: 'stats.nii',
            dims: [8, 8, 8],
            mm: 2,
            datatype: 16,
            img: values,
          }),
          colormap: 'redyell',
          colormapNegative: 'winter',
          calMin: 3,
          calMax: 6,
          calMinNeg: -3,
          calMaxNeg: -6,
        },
      ])
    },
    steps: [
      {
        name: 'negative-only',
        run: async ({ nv }) => {
          await nv.setVolume(1, { calMin: 5, calMax: 6 })
        },
      },
      {
        name: 'thresholded',
        run: async ({ nv }) => {
          await nv.setVolume(1, { calMinNeg: -5, calMaxNeg: -6 })
        },
      },
      {
        name: 'restored',
        sameAs: 'cinematic-stats',
        run: async ({ nv }) => {
          await nv.setVolume(1, { calMin: 3, calMinNeg: -3 })
        },
      },
      {
        name: 'translucent',
        run: async ({ nv }) => {
          await nv.setVolume(1, { opacity: 0.1 })
        },
      },
      {
        name: 'hidden',
        sameAs: 'cinematic-stats--thresholded',
        run: async ({ nv }) => {
          await nv.setVolume(1, { opacity: 1, visible: false })
        },
      },
      {
        name: 'recoloured',
        run: async ({ nv }) => {
          await nv.setVolume(1, {
            visible: true,
            colormap: 'winter',
            colormapNegative: 'redyell',
          })
        },
      },
      {
        name: 'moved',
        sameAs: 'cinematic-stats--thresholded',
        run: async ({ nv }) => {
          await nv.setVolumeAffine(1, [
            [2, 0, 0, 40],
            [0, 2, 0, -8],
            [0, 0, 2, -8],
            [0, 0, 0, 1],
          ])
        },
      },
      {
        name: 'realigned',
        sameAs: 'cinematic-stats--recoloured',
        run: async ({ nv }) => {
          await nv.resetVolumeAffine(1)
        },
      },
      {
        name: 'cleared-data',
        sameAs: 'cinematic-stats--thresholded',
        run: async ({ nv }) => {
          ;(globalThis as unknown as { __values?: Float32Array }).__values =
            Float32Array.from(nv.volumes[1].img as Float32Array)
          await nv.updateVolumeData(1, new Float32Array(8 ** 3))
        },
      },
      {
        // A clip plane that misses the statistics changes nothing.
        name: 'outside-clip',
        sameAs: 'cinematic-stats--recoloured',
        run: async ({ nv }) => {
          const g = globalThis as unknown as { __values: Float32Array }
          await nv.updateVolumeData(1, g.__values)
          nv.setClipPlanes([[-0.9, 0, 0]])
        },
      },
      {
        // clipPlaneOverlay clips the overlays too.
        name: 'clipped',
        sameAs: 'cinematic-stats--thresholded',
        run: async ({ nv, check }) => {
          nv.clipPlaneOverlay = true
          const { errors } = (globalThis as unknown as Stash).__e2e
          check(errors.length === 0, `page errors: ${errors}`)
        },
      },
    ],
  },
  {
    // Overlays draw over a hidden background, whether it is hidden by
    // opacity 0 or by `visible`.
    name: 'cinematic-hidden-background',
    options: {
      sliceType: RENDER,
      volumeRenderMode: CINEMATIC,
      volumeCinematic: { maxFrames: 2 },
      azimuth: 180,
      elevation: 0,
    },
    setup: async ({ nv, p }) => {
      const values = new Float32Array(16 ** 3)
      for (let z = 4; z < 12; z++)
        for (let y = 4; y < 12; y++)
          for (let x = 4; x < 12; x++) values[x + 16 * (y + 16 * z)] = 4
      await nv.loadVolumes([
        {
          url: p.nifti({
            name: 'base.nii',
            dims: [16, 16, 16],
            img: new Uint8Array(16 ** 3).fill(100),
          }),
          calMin: 0,
          calMax: 255,
        },
        {
          url: p.nifti({
            name: 'stats.nii',
            dims: [16, 16, 16],
            datatype: 16,
            img: values,
          }),
          colormap: 'redyell',
          calMin: 3,
          calMax: 6,
        },
      ])
      await nv.setVolume(0, { opacity: 0 })
    },
    steps: [
      {
        name: 'invisible',
        sameAs: 'cinematic-hidden-background',
        run: async ({ nv }) => {
          await nv.setVolume(0, { opacity: 1, visible: false })
        },
      },
    ],
  },
  {
    // Overlay alpha matches the classic march on anisotropic voxels: 4 mm
    // slices seen from above, so a ray crosses one overlay voxel (a per-mm
    // correction would count ~4 samples, ~4x the alpha). The background is
    // transparent, so the canvas alpha is the overlay's.
    name: 'cinematic-anisotropic',
    options: {
      sliceType: RENDER,
      volumeRenderMode: CINEMATIC,
      volumeCinematic: { maxFrames: 32 },
      isOverlayOpacityCorrected: true,
      backgroundColor: [0, 0, 0, 0],
      azimuth: 0,
      elevation: 90,
    },
    setup: async ({ nv, lib, p, check, settle }) => {
      nv.addColormap('cinematic_empty', {
        R: [0, 0],
        G: [0, 0],
        B: [0, 0],
        A: [0, 0],
      })
      const affine = [1, 0, 0, -8, 0, 1, 0, -8, 0, 0, 4, -32, 0, 0, 0, 1]
      const values = new Float32Array(16 ** 3)
      for (let i = 0; i < 256; i++) values[i + 256 * 8] = 4
      await nv.loadVolumes([
        {
          url: p.nifti({
            name: 'base.nii',
            dims: [16, 16, 16],
            mm: [1, 1, 4],
            affine,
            img: new Uint8Array(16 ** 3).fill(100),
          }),
          colormap: 'cinematic_empty',
          calMin: 0,
          calMax: 255,
        },
        {
          url: p.nifti({
            name: 'stats.nii',
            dims: [16, 16, 16],
            mm: [1, 1, 4],
            affine,
            datatype: 16,
            img: values,
          }),
          colormap: 'redyell',
          calMin: 3,
          calMax: 6,
          opacity: 0.1,
        },
      ])
      const centreAlpha = async () => {
        await settle()
        const img = nv.getCanvasImage()
        if (!img) throw new Error('getCanvasImage drew no frame')
        return img.data[4 * (80 * img.width + 80) + 3]
      }
      const cinematic = await centreAlpha()
      nv.volumeRenderMode = lib.VOLUME_RENDER_MODE.COMPOSITE
      const classic = await centreAlpha()
      nv.volumeRenderMode = lib.VOLUME_RENDER_MODE.CINEMATIC
      check(classic > 10, `classic alpha ${classic}`)
      check(
        Math.abs(cinematic - classic) <= 6,
        `cinematic alpha ${cinematic} vs classic ${classic}`,
      )
    },
  },
  {
    // An affine change moves the volume in the cinematic geometry.
    name: 'cinematic-affine',
    options: {
      sliceType: RENDER,
      volumeRenderMode: CINEMATIC,
      volumeCinematic: { maxFrames: 2 },
    },
    setup: async ({ nv, view, p, check, settle }) => {
      await nv.loadVolumes([{ url: p.anatomy(), calMin: 0, calMax: 255 }])
      await settle()
      const before = Array.from(view().cinematicRenderer.geometry.mm2frac)
      const affine = nv.getVolumeAffine(0)
      affine[0][3] += 8
      await nv.setVolumeAffine(0, affine)
      await settle()
      const after = Array.from(view().cinematicRenderer.geometry.mm2frac)
      // frac = mm2frac * mm: 8 mm over the x extent of the volume.
      const frac2mm = nv.volumes[0].frac2mm as Float32Array
      const shift = (before[12] - after[12]) * frac2mm[0]
      check(Math.abs(shift - 8) < 1e-3, `shift ${shift}`)
    },
  },
  {
    // An RGB background falls back to COMPOSITE, with a warning.
    name: 'cinematic-rgb',
    options: {
      sliceType: RENDER,
      volumeRenderMode: CINEMATIC,
      volumeCinematic: { maxFrames: 2 },
    },
    setup: async ({ nv, view, p, check, settle }) => {
      const warnings: string[] = []
      const warn = console.warn
      console.warn = (...a: unknown[]) => {
        warnings.push(a.map(String).join(' '))
        warn(...a)
      }
      await nv.loadVolumes([{ url: p.rgb() }])
      await settle()
      console.warn = warn
      const tiles = view().cinematicRenderer.tiles.size
      check(tiles === 0, `${tiles} cinematic tiles`)
      check(
        warnings.some((w) => w.includes('RGB/RGBA')),
        `warnings: ${warnings}`,
      )
    },
  },
  {
    // CINEMATIC draws the drawing as its labels, unless an overlay is visible
    // (it warns), at any nonzero fill opacity.
    name: 'cinematic-drawing',
    options: {
      sliceType: RENDER,
      volumeRenderMode: CINEMATIC,
      volumeCinematic: { maxFrames: 2 },
    },
    setup: async ({ nv, view, p, check, settle }) => {
      await nv.loadVolumes([{ url: p.anatomy(), calMin: 0, calMax: 255 }])
      const hasLabels = () => view().cinematicRenderer.hasLabels
      const warnings: string[] = []
      const warn = console.warn
      console.warn = (...a: unknown[]) => {
        warnings.push(a.map(String).join(' '))
        warn(...a)
      }
      const ctx = nv.createExtensionContext()
      ctx.createEmptyDrawing()
      await settle()
      check(!hasLabels(), 'an empty drawing has no labels')
      ctx.drawing?.update(p.drawingBitmap())
      await settle()
      check(hasLabels(), 'an edit reaches the labels')
      await nv.addVolume({ url: p.anatomy(), colormap: 'red' })
      await settle()
      check(!hasLabels(), 'the overlay comes first')
      check(
        warnings.some((w) => w.includes('drawing layer')),
        `warnings: ${warnings}`,
      )
      await nv.setVolume(1, { visible: false })
      nv.drawOpacity = 1 / 255
      await settle()
      console.warn = warn
      check(hasLabels(), 'the drawing returns')
    },
  },
  {
    // Labels survive a late switch from COMPOSITE and a hidden background;
    // with nothing visible the tile is released.
    name: 'cinematic-labels',
    options: {
      sliceType: RENDER,
      volumeCinematic: { maxFrames: 2 },
    },
    setup: async ({ nv, view, lib, p, check, settle }) => {
      nv.addColormap('e2eOctants', p.octantsColormap())
      await nv.loadVolumes([
        { url: p.anatomy() },
        { url: p.labels(), colormap: 'e2eOctants' },
      ])
      await settle()
      nv.volumeRenderMode = lib.VOLUME_RENDER_MODE.CINEMATIC
      await nv.setVolume(0, { visible: false })
      await settle()
      const frames = [...view().cinematicRenderer.tiles.values()].map(
        (t) => t.frame,
      )
      check(frames.length === 1 && frames[0] === 2, `frames ${frames}`)
    },
    steps: [
      {
        name: 'nothing-visible',
        run: async ({ nv, view, check, settle }) => {
          await nv.setVolume(1, { visible: false })
          await settle()
          const tiles = view().cinematicRenderer.tiles.size
          check(tiles === 0, `${tiles} tiles with nothing visible`)
        },
      },
    ],
  },
  {
    // A PAQD atlas draws with a statistical overlay: label 1 (green) is
    // certain on one side, too improbable to show on the other.
    name: 'cinematic-paqd',
    options: {
      sliceType: RENDER,
      volumeRenderMode: CINEMATIC,
      volumeCinematic: { maxFrames: 2 },
      azimuth: 180,
      elevation: 0,
    },
    setup: async ({ nv, p }) => {
      nv.addColormap('e2ePaqd', {
        R: [0, 0],
        G: [0, 255],
        B: [0, 0],
        labels: ['', 'one'],
      })
      const paqd = new Uint8Array(4 * 16 ** 3)
      const values = new Float32Array(16 ** 3)
      for (let z = 4; z < 12; z++)
        for (let y = 4; y < 12; y++)
          for (let x = 2; x < 14; x++) {
            const i = x + 16 * (y + 16 * z)
            // Apart: renderers round a shared surface differently.
            if (z < 9) paqd.set([1, 0, x < 8 ? 255 : 50, 0], 4 * i)
            else if (z > 9) values[i] = 6
          }
      const dims: [number, number, number] = [16, 16, 16]
      await nv.loadVolumes([
        {
          url: p.nifti({
            name: 'base.nii',
            dims,
            img: new Uint8Array(16 ** 3).fill(100),
          }),
          calMin: 0,
          calMax: 255,
          opacity: 0,
        },
        {
          url: p.nifti({
            name: 'paqd.nii',
            dims,
            datatype: 2304,
            intent: 1002,
            img: paqd,
          }),
          colormap: 'e2ePaqd',
        },
        {
          url: p.nifti({ name: 'stats.nii', dims, datatype: 16, img: values }),
          colormap: 'redyell',
          calMin: 3,
          calMax: 6,
        },
      ])
    },
    steps: [
      {
        name: 'low-threshold',
        run: async ({ nv }) => {
          nv.volumePaqdUniforms = [0.01, 0.1, 0.5, 1]
        },
      },
    ],
  },
  {
    // Labels in CINEMATIC from the first frame (cinematic-labels switches late).
    name: 'cinematic-labels-start',
    options: {
      sliceType: RENDER,
      volumeRenderMode: CINEMATIC,
      volumeCinematic: { maxFrames: 2 },
    },
    setup: async ({ nv, view, p, check, settle }) => {
      nv.addColormap('e2eOctants', p.octantsColormap())
      await nv.loadVolumes([
        { url: p.anatomy() },
        { url: p.labels(), colormap: 'e2eOctants' },
      ])
      await settle()
      const frames = [...view().cinematicRenderer.tiles.values()].map(
        (t) => t.frame,
      )
      check(frames.length === 1 && frames[0] === 2, `frames ${frames}`)
    },
  },
  {
    // A negative clip alpha tints the cinematic cut face (here green); 0
    // leaves it untinted.
    name: 'cinematic-clip',
    options: {
      sliceType: RENDER,
      volumeRenderMode: CINEMATIC,
      volumeCinematic: { maxFrames: 2 },
      azimuth: 180,
      elevation: 0,
    },
    setup: async ({ nv, p }) => {
      await nv.loadVolumes([{ url: p.anatomy(), calMin: 0, calMax: 255 }])
      nv.setClipPlanes([[0, 180, 0]])
      nv.clipPlaneColor = [0, 1, 0, 0]
    },
    steps: [
      {
        name: 'tinted',
        run: async ({ nv }) => {
          nv.clipPlaneColor = [0, 1, 0, -1]
        },
      },
    ],
  },
]

registerScenes(SCENES)
