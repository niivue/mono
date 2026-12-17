/**
 * Magic wand (click-to-segment) with @niivue/nv-ext-drawing: hover previews
 * the region, a click applies it.
 *
 * `magicWandRegion` fills on a Web Worker, so the page keeps drawing. It copies
 * only the box the wand can reach ("2D only" or "Max dist" bound it; unbounded,
 * the box is the whole volume) and the result is written back with
 * `ctx.drawing.updateRegion`.
 */
import { el as $ } from '@niivue/demo-kit/ui'
import type {
  BackgroundVolumeAccess,
  DrawingDims,
  NVExtensionContext,
} from '@niivue/niivue'
import {
  type Connectivity,
  type MagicWandRegion,
  type MagicWandResult,
  magicWandRegion,
  type ThresholdMode,
} from '@niivue/nv-ext-drawing'

type Seed = [number, number, number]
/**
 * A preview and the seed and options it was made with: a click elsewhere, or
 * after a control changed under a still pointer, must not apply it.
 */
type Preview = MagicWandRegion & { key: string }
const keyOf = (seed: Seed, opts: object) => JSON.stringify([seed, opts])

export type Wand = {
  /**
   * Take the preview out, drop any pending fill (it would land on a stale
   * drawing) and stop previews until `resume`: call around another edit.
   */
  suspend(): void
  resume(): void
  /** Drop the preview and any pending fill (the tool changed). */
  clear(): void
  /**
   * Settles once the queued fills have committed, with the preview out: true,
   * or false if another edit (Clear, Undo…) dropped them meanwhile.
   */
  idle(): Promise<boolean>
}

/**
 * `isActive`: the wand tool is chosen. `penValue`: the label it paints.
 * `onApply`: a fill was committed (one undo step).
 */
export function setupWand(
  ctx: NVExtensionContext,
  status: HTMLElement,
  isActive: () => boolean,
  penValue: () => number,
  onApply: () => void,
): Wand {
  const toleranceSlider = $<HTMLInputElement>('toleranceSlider')
  const percentSlider = $<HTMLInputElement>('percentSlider')
  const thresholdModeSelect = $<HTMLSelectElement>('thresholdModeSelect')
  const maxDistInput = $<HTMLInputElement>('maxDistInput')
  const is2DCb = $<HTMLInputElement>('is2DCb')
  const connectivitySelect = $<HTMLSelectElement>('connectivitySelect')

  toleranceSlider.oninput = () => {
    $('toleranceVal').textContent = toleranceSlider.value
  }
  percentSlider.oninput = () => {
    $('percentVal').textContent = `${percentSlider.value}%`
  }
  const usesPercent = () =>
    thresholdModeSelect.value === 'percent' ||
    thresholdModeSelect.value === 'auto'
  thresholdModeSelect.onchange = () => {
    toleranceSlider.disabled = usesPercent()
    percentSlider.disabled = !usesPercent()
  }
  thresholdModeSelect.onchange(new Event('change'))

  let previewGen = 0
  // The preview in the drawing, and the one a frame has rendered: a click
  // commits only what the user has seen.
  let drawnPreview: Preview | null = null
  let shownPreview: Preview | null = null
  // One preview runs at a time; a hover meanwhile only replaces the next seed,
  // so an unbounded 3D wand never queues whole volumes on the worker.
  let previewRunning = false
  let nextHover: { seed: Seed; sliceType: number } | null = null
  // Applied fills run one at a time, each from the fill before it.
  let fillQueue = Promise.resolve()
  let pendingFills = 0
  // Raised by every other edit: a fill begun before is stale.
  let drawingGen = 0
  // Other edits running (they can overlap): no previews until all are done.
  let suspended = 0

  /** Copy a box's voxels into the drawing without redrawing. */
  function writeBox(
    bitmap: Uint8Array,
    { dimX, dimY }: DrawingDims,
    { box, voxels }: { box: MagicWandRegion['box']; voxels: Uint8Array },
  ) {
    const sx = box.max[0] - box.min[0] + 1
    let o = 0
    for (let z = box.min[2]; z <= box.max[2]; z++) {
      for (let y = box.min[1]; y <= box.max[1]; y++) {
        bitmap.set(
          voxels.subarray(o, o + sx),
          box.min[0] + dimX * (y + dimY * z),
        )
        o += sx
      }
    }
  }

  /**
   * Run the wand on the drawing without the preview. The region is cropped
   * before `magicWandRegion` returns, so the preview is swapped out and back
   * in synchronously: no frame shows the drawing without it.
   */
  function fillRegion(seed: Seed, opts: WandOptions) {
    const dr = ctx.drawing
    const bg = ctx.backgroundVolume
    if (!dr || !bg) return null
    const preview = drawnPreview
    if (preview)
      writeBox(dr.bitmap, dr.dims, { box: preview.box, voxels: preview.before })
    try {
      return magicWandRegion(
        seed,
        dr.bitmap,
        dr.dims,
        (box) => bg.imgRASRegion(box),
        opts,
        dr.voxelSizeMM,
      )
    } finally {
      if (preview) writeBox(dr.bitmap, dr.dims, preview)
    }
  }

  type WandOptions = ReturnType<typeof buildWandOptions>
  /** The controls now: a queued fill keeps those of its click. */
  function buildWandOptions(bg: BackgroundVolumeAccess, sliceAxis: number) {
    const mode = thresholdModeSelect.value as ThresholdMode
    // magicWand reads raw bg.imgRAS; calMin/calMax are scaled by scl_slope/scl_inter.
    const { scl_slope, scl_inter } = bg.hdr
    const toRaw = (v: number) => (v - scl_inter) / scl_slope
    const lo = toRaw(bg.calMin ?? bg.robustMin ?? 0)
    const hi = toRaw(bg.calMax ?? bg.robustMax ?? 1)
    return {
      tolerance: parseFloat(toleranceSlider.value),
      thresholdMode: mode,
      percent: usesPercent() ? parseFloat(percentSlider.value) / 100 : 0,
      // A negative scl_slope swaps the raw ends.
      calMin: Math.min(lo, hi),
      calMax: Math.max(lo, hi),
      connectivity: parseInt(connectivitySelect.value, 10) as Connectivity,
      maxDistanceMM: maxDistInput.value.trim()
        ? parseFloat(maxDistInput.value)
        : Number.POSITIVE_INFINITY,
      is2D: is2DCb.checked,
      sliceAxis,
      penValue: penValue(),
    }
  }

  function clearPreview() {
    ++previewGen // drop a preview still being computed
    nextHover = null
    const preview = drawnPreview
    drawnPreview = shownPreview = null
    if (preview) ctx.drawing?.updateRegion(preview.box, preview.before)
  }

  const describe = (r: MagicWandResult, ms: number) =>
    `${r.filledCount} voxels, intensity ${r.intensityMin.toFixed(0)}–` +
    `${r.intensityMax.toFixed(0)}` +
    `${r.isBright === undefined ? '' : r.isBright ? ' (bright)' : ' (dark)'}, ${ms.toFixed(0)} ms`

  async function runPreview(seed: Seed, sliceType: number) {
    if (previewRunning) {
      nextHover = { seed, sliceType }
      return
    }
    previewRunning = true
    const gen = ++previewGen
    const t0 = performance.now()
    try {
      const bg = ctx.backgroundVolume
      const opts = bg && buildWandOptions(bg, sliceType)
      const filled = opts && (await fillRegion(seed, opts))
      const dr = ctx.drawing
      if (!opts || !filled || !dr || gen !== previewGen) return
      const preview: Preview = { ...filled, key: keyOf(seed, opts) }
      // Take the preview before this one out, then put this one in: both
      // land in the same frame.
      if (drawnPreview) dr.updateRegion(drawnPreview.box, drawnPreview.before)
      dr.updateRegion(preview.box, preview.voxels)
      drawnPreview = preview
      // rAF callbacks run in order, and the update has already queued (or
      // found) NiiVue's frame, so this runs after the frame that shows it.
      requestAnimationFrame(() => {
        if (drawnPreview !== preview) return
        shownPreview = preview
        status.textContent = `Preview: ${describe(preview.result, performance.now() - t0)}`
      })
    } finally {
      previewRunning = false
      const next = nextHover
      nextHover = null
      if (next) runPreview(next.seed, next.sliceType)
    }
  }

  ctx.on('slicePointerMove', (e) => {
    if (!isActive() || suspended || e.detail.pointerEvent.buttons !== 0) return
    // No preview while fills are queued: a click then queues a fill at its
    // own seed, so a preview would show a region the click does not apply.
    if (pendingFills) return
    runPreview(e.detail.voxel as Seed, e.detail.sliceType)
  })

  ctx.on('slicePointerUp', (e) => {
    // While suspended (Open is replacing the drawing) the handle is stale.
    if (!isActive() || suspended || e.detail.pointerEvent.button !== 0) return
    const dr = ctx.drawing
    const bg = ctx.backgroundVolume
    if (!dr || !bg) return
    const seed = e.detail.voxel as Seed
    // The click's options apply even if its fill waits behind others.
    const opts = buildWandOptions(bg, e.detail.sliceType)
    // Only the preview of this voxel with these options: the slice or a
    // control may have changed under a still pointer since it was drawn.
    if (shownPreview?.key === keyOf(seed, opts)) {
      // Commit the preview on screen: the drawing may hold a newer one not
      // yet rendered. Take it out, push the undo snapshot, then apply the
      // shown one, so Undo reverts it.
      const kept = shownPreview
      clearPreview()
      dr.pushUndo()
      dr.updateRegion(kept.box, kept.voxels)
      status.textContent = status.textContent.replace('Preview', 'Applied')
      onApply()
      return
    }
    // No matching preview on screen (a fast click): fill on the worker.
    const gen = drawingGen
    const t0 = performance.now()
    clearPreview()
    ++pendingFills
    status.textContent = 'Applying…'
    const fill = async () => {
      try {
        if (gen !== drawingGen) return
        // Read once the fill before this one has committed.
        const region = await fillRegion(seed, opts)
        if (gen !== drawingGen || !region) return
        dr.pushUndo() // one snapshot per applied fill, so Undo reverts it
        dr.updateRegion(region.box, region.voxels)
        status.textContent = `Applied: ${describe(region.result, performance.now() - t0)}`
        onApply()
      } catch (err) {
        if (gen === drawingGen) status.textContent = `Fill failed: ${err}`
      } finally {
        --pendingFills
      }
    }
    fillQueue = fillQueue.then(fill, fill) // a failed fill must not stall the rest
  })

  ctx.on('slicePointerLeave', () => clearPreview())

  return {
    suspend() {
      ++drawingGen
      suspended++
      clearPreview()
    },
    resume() {
      suspended--
    },
    clear() {
      ++drawingGen
      clearPreview()
    },
    async idle() {
      const gen = drawingGen
      await fillQueue
      clearPreview()
      return gen === drawingGen
    },
  }
}
