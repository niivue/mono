/**
 * Example: Magic Wand (click-to-segment) using @niivue/nv-ext-drawing
 * and the NiiVue extension context.
 *
 * A wand that "2D only" or "Max dist" bounds runs `magicWandRegion` on the
 * transfer-based Web Worker: only the box the wand can reach is copied to the
 * worker and written back with `ctx.drawing.updateRegion`, so a preview costs
 * the same on a volume of any size.
 *
 * An unbounded 3D wand can reach the whole volume, so it uses SharedArrayBuffer
 * (no copy to or from the worker). That needs a cross-origin isolated page
 * (COOP/COEP headers): the dev server sends them, GitHub Pages cannot, so
 * there the demo uses the transfer worker. Check "Transfer only" to use that
 * worker anyway.
 *
 * All coordinate picking is handled by the extension context's
 * slicePointerMove / slicePointerUp events — no manual hit-testing.
 */
import type { NVExtensionEventMap } from '@niivue/niivue'
import NiiVue from '@niivue/niivue'
import {
  type Connectivity,
  type MagicWandRegion,
  type MagicWandResult,
  MagicWandShared,
  magicWandRegion,
  type ThresholdMode,
} from '@niivue/nv-ext-drawing'
import { demoVolumeUrl, reportStrokeFrames } from './timing'

function $<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id)
  if (!el) throw new Error(`Element #${id} not found`)
  return el as T
}

// --- UI refs ---
const status = $('status')
const timing = $('timing')
const sliceTypeSelect = $<HTMLSelectElement>('sliceType')
const useWebGPUCb = $<HTMLInputElement>('useWebGPU')
const modeSelect = $<HTMLSelectElement>('modeSelect')
const penColorSelect = $<HTMLSelectElement>('penColor')
const undoBtn = $<HTMLButtonElement>('undoBtn')
const clearBtn = $<HTMLButtonElement>('clearBtn')
const toleranceSlider = $<HTMLInputElement>('toleranceSlider')
const toleranceVal = $('toleranceVal')
const toleranceGroup = $('toleranceGroup')
const percentSlider = $<HTMLInputElement>('percentSlider')
const percentVal = $('percentVal')
const percentGroup = $('percentGroup')
const thresholdModeSelect = $<HTMLSelectElement>('thresholdModeSelect')
const maxDistInput = $<HTMLInputElement>('maxDistInput')
const is2DCb = $<HTMLInputElement>('is2DCb')
const connectivitySelect = $<HTMLSelectElement>('connectivitySelect')
const useTransferCb = $<HTMLInputElement>('useTransferCb')
const wandParams = $('wandParams')

toleranceSlider.oninput = () => {
  toleranceVal.textContent = toleranceSlider.value
}
percentSlider.oninput = () => {
  percentVal.textContent = (Number(percentSlider.value) / 100).toFixed(2)
}
thresholdModeSelect.onchange = () => {
  const mode = thresholdModeSelect.value
  const usesTol = mode === 'symmetric' || mode === 'bright' || mode === 'dark'
  const usesPct = mode === 'percent' || mode === 'auto'
  toleranceGroup.style.display = usesTol ? '' : 'none'
  percentGroup.style.display = usesPct ? '' : 'none'
}

modeSelect.onchange = () => {
  const isWand = modeSelect.value === 'wand'
  wandParams.style.display = isWand ? 'flex' : 'none'
  ++drawingGen // a pending fill must not land over pen strokes
  clearPreview()
  nv.drawIsEnabled = !isWand
  if (isWand) {
    snapshotCommitted()
    // The shared worker still holds the drawing from before any pen strokes.
    sharedStale = true
  }
  status.textContent = isWand
    ? 'Magic Wand mode \u2014 hover to preview, click to apply.'
    : 'Draw mode \u2014 draw on slices with the pen.'
}

// --- Initialize NiiVue + extension context ---
// ?backend=webgpu|webgl2 as the other demos; else NiiVue's default.
const backendParam = new URLSearchParams(location.search).get('backend')
const nv = new NiiVue(
  backendParam === 'webgpu' || backendParam === 'webgl2'
    ? { backend: backendParam }
    : {},
)
const ctx = nv.createExtensionContext()

ctx.on('locationChange', (e) => {
  $('location').innerHTML = `&nbsp;&nbsp;${e.detail.string}`
})

const canvas = $<HTMLCanvasElement>('gl1')
await nv.attachToCanvas(canvas)
await nv.loadVolumes([{ url: demoVolumeUrl() }])
reportStrokeFrames(
  canvas,
  () => nv.drawIsEnabled,
  (text) => {
    timing.textContent = text
  },
)

// Detect actual backend and sync checkbox
useWebGPUCb.checked = nv.backend === 'webgpu'

// --- WebGPU / WebGL2 toggle ---
useWebGPUCb.onchange = async () => {
  const backend = useWebGPUCb.checked ? 'webgpu' : 'webgl2'
  status.textContent = `Switching to ${backend}\u2026`
  const ok = await nv.reinitializeView({ backend })
  useWebGPUCb.checked = nv.backend === 'webgpu'
  status.textContent = ok
    ? `Backend: ${nv.backend}`
    : `Failed to switch to ${backend}`
}

ctx.createEmptyDrawing()
nv.drawIsEnabled = false

// --- Drawing controls ---
penColorSelect.onchange = () => {
  nv.drawPenValue = parseInt(penColorSelect.value, 10)
}

undoBtn.onclick = () => {
  ++drawingGen
  // Undo replaces the whole drawing, preview included: nothing to put back.
  ++previewGen
  drawnPreview = shownPreview = null
  ctx.drawUndo()
  snapshotCommitted()
  sharedStale = true
  status.textContent = 'Undone.'
}

clearBtn.onclick = () => {
  ++drawingGen
  ctx.closeDrawing()
  ctx.createEmptyDrawing()
  if (modeSelect.value === 'wand') nv.drawIsEnabled = false
  if (wandShared) {
    wandShared.dispose()
    wandShared = null
    sharedReady = false
  }
  snapshotCommitted()
  sharedStale = false
  drawnPreview = shownPreview = null
  status.textContent = 'Drawing cleared.'
}

sliceTypeSelect.onchange = () => {
  nv.sliceType = parseInt(sliceTypeSelect.value, 10)
}

// ---------------------------------------------------------------------------
// Preview state
// ---------------------------------------------------------------------------

// The drawing without a preview. Both workers fill from it.
let committedBitmap: Uint8Array | null = null
let previewGen = 0
// A preview is the whole drawing (shared worker) or the box the wand could
// reach (transfer worker), with the drawing in that box before the fill.
type Preview = Uint8Array | MagicWandRegion
// The preview in the drawing, and the one a frame has rendered: a click
// commits only what the user has seen.
let drawnPreview: Preview | null = null
let shownPreview: Preview | null = null
// Raised when committedBitmap changes without the shared worker: its copy is
// brought up to date when that worker is next used.
let sharedStale = false
// Applied fills run one at a time, each from the fill before it.
let fillQueue = Promise.resolve()
let pendingFills = 0
// Raised by Clear, Undo and mode switches: a fill begun before is stale.
let drawingGen = 0

function snapshotCommitted() {
  const dr = ctx.drawing
  if (dr?.bitmap) committedBitmap = dr.bitmap.slice()
}
snapshotCommitted()

/** Record an applied region fill in committedBitmap. */
function commitRegion({ box, voxels }: MagicWandRegion) {
  const dr = ctx.drawing
  if (!dr || !committedBitmap) return
  const { dimX, dimY } = dr.dims
  const sx = box.max[0] - box.min[0] + 1
  let o = 0
  for (let z = box.min[2]; z <= box.max[2]; z++) {
    for (let y = box.min[1]; y <= box.max[1]; y++) {
      const row = box.min[0] + dimX * (y + dimY * z)
      committedBitmap.set(voxels.subarray(o, o + sx), row)
      o += sx
    }
  }
  sharedStale = true
}

// ---------------------------------------------------------------------------
// SharedArrayBuffer — for an unbounded 3D wand (initialized on first use)
// ---------------------------------------------------------------------------

let wandShared: MagicWandShared | null = null
let sharedReady = false

async function initSharedIfNeeded() {
  if (wandShared) return
  const dr = ctx.drawing
  const bg = ctx.backgroundVolume
  if (!dr || !bg?.imgRAS) return
  status.textContent = 'Initializing SharedArrayBuffer worker\u2026'

  const committed =
    committedBitmap ||
    new Uint8Array(dr.dims.dimX * dr.dims.dimY * dr.dims.dimZ)

  wandShared = new MagicWandShared(
    dr.dims,
    bg.imgRAS,
    committed,
    dr.voxelSizeMM,
  )

  sharedStale = false // a fill committed while it starts raises this again
  const created = wandShared
  await created.ready
  if (wandShared !== created) return // cleared while starting
  sharedReady = true
  status.textContent = 'Ready \u2014 hover to preview, click to apply.'
}

if (typeof SharedArrayBuffer === 'undefined') {
  // Not a cross-origin isolated page: the transfer worker does every fill.
  useTransferCb.checked = true
  useTransferCb.disabled = true
}
status.textContent = 'Ready \u2014 hover to preview, click to apply.'

/** Whether "2D only" or "Max dist" keeps the wand within a box around its seed. */
function wandIsBounded(): boolean {
  return is2DCb.checked || maxDistInput.value.trim() !== ''
}

// --- Helpers ---

function buildWandOptions(sliceAxis: number) {
  const bg = ctx.backgroundVolume
  if (!bg) return null
  const mode = thresholdModeSelect.value as ThresholdMode
  const usesPct = mode === 'percent' || mode === 'auto'
  // magicWand reads raw bg.imgRAS; calMin/calMax are scaled by scl_slope/scl_inter.
  const { scl_slope, scl_inter } = bg.hdr
  const toRaw = (v: number) => (v - scl_inter) / scl_slope
  return {
    tolerance: parseFloat(toleranceSlider.value),
    thresholdMode: mode,
    percent: usesPct ? parseFloat(percentSlider.value) / 100 : 0,
    calMin: toRaw(bg.calMin ?? bg.robustMin ?? 0),
    calMax: toRaw(bg.calMax ?? bg.robustMax ?? 1),
    connectivity: parseInt(connectivitySelect.value, 10) as Connectivity,
    maxDistanceMM: maxDistInput.value.trim()
      ? parseFloat(maxDistInput.value)
      : Number.POSITIVE_INFINITY,
    is2D: is2DCb.checked,
    sliceAxis,
    penValue: parseInt(penColorSelect.value, 10),
  }
}

function clearPreview() {
  ++previewGen // drop a preview still being computed
  const preview = drawnPreview
  if (!preview) return
  drawnPreview = shownPreview = null
  const dr = ctx.drawing
  if (!dr?.bitmap) return
  if (preview instanceof Uint8Array) {
    if (committedBitmap) dr.update(committedBitmap)
  } else {
    dr.updateRegion(preview.box, preview.before)
  }
}

function formatStatus(
  prefix: string,
  result: MagicWandResult,
  seed: number[],
  elapsed: string,
  backend: string,
): string {
  const brightStr =
    result.isBright !== undefined
      ? ` (${result.isBright ? 'bright' : 'dark'})`
      : ''
  const suffix = prefix === 'Preview' ? ' \u2014 click to apply' : ''
  return (
    `${prefix}: ${result.filledCount} voxels at [${seed}], ` +
    `intensity=${result.seedIntensity.toFixed(1)}, ` +
    `range=[${result.intensityMin.toFixed(1)}, ${result.intensityMax.toFixed(1)}]${brightStr} ` +
    `(${elapsed} ms, ${backend})${suffix}`
  )
}

// ---------------------------------------------------------------------------
// Preview on slicePointerMove
// ---------------------------------------------------------------------------

// --- SharedArrayBuffer (zero-copy): the whole volume ---

async function runPreviewShared(
  seed: [number, number, number],
  sliceType: number,
) {
  if (!wandShared) return
  const opts = buildWandOptions(sliceType)
  if (!opts) return
  if (sharedStale && committedBitmap) {
    wandShared.updateCommitted(committedBitmap)
    sharedStale = false
  }
  const gen = ++previewGen
  const t0 = performance.now()
  const result = await wandShared.preview(seed, opts)
  const elapsed = (performance.now() - t0).toFixed(1)
  // A non-null result is the latest request, so the worker is idle: copy now.
  if (!result || gen !== previewGen) return
  showPreview(
    wandShared.bitmap.slice(),
    formatStatus('Preview', result, seed, elapsed, 'shared'),
    t0,
  )
}

/** `requestedAt`: when the pointer move that asked for this preview arrived. */
function showPreview(preview: Preview, text: string, requestedAt: number) {
  const dr = ctx.drawing
  if (!dr) return
  if (preview instanceof Uint8Array) {
    dr.update(preview)
  } else {
    // Take the preview before this one out, then put this one in: both land
    // in the same frame.
    if (drawnPreview instanceof Uint8Array) {
      if (committedBitmap) dr.update(committedBitmap)
    } else if (drawnPreview) {
      dr.updateRegion(drawnPreview.box, drawnPreview.before)
    }
    dr.updateRegion(preview.box, preview.voxels)
  }
  drawnPreview = preview
  // rAF callbacks run in order, and the update has already queued (or found)
  // NiiVue's frame, so this runs after the frame that uploads the preview.
  requestAnimationFrame(() => {
    if (drawnPreview !== preview) return
    shownPreview = preview
    status.textContent = text
    timing.textContent = `Preview drawn ${(performance.now() - requestedAt).toFixed(0)} ms after the pointer moved`
  })
}

// --- Transfer-based worker: the wand's box only ---

async function runPreviewWorker(
  seed: [number, number, number],
  sliceType: number,
) {
  const dr = ctx.drawing
  const bg = ctx.backgroundVolume
  if (!dr || !bg || !committedBitmap) return
  const opts = buildWandOptions(sliceType)
  if (!opts) return
  const gen = ++previewGen
  const t0 = performance.now()
  const region = await magicWandRegion(
    seed,
    committedBitmap, // read before the call returns: no copy needed
    dr.dims,
    (box) => bg.imgRASRegion(box),
    opts,
    dr.voxelSizeMM,
  )
  const elapsed = (performance.now() - t0).toFixed(1)
  if (!region || gen !== previewGen) return
  showPreview(
    region,
    formatStatus('Preview', region.result, seed, elapsed, 'worker'),
    t0,
  )
}

// ---------------------------------------------------------------------------
// Pointer event bindings
// ---------------------------------------------------------------------------

type SlicePointerDetail = NVExtensionEventMap['slicePointerMove']

ctx.on('slicePointerMove', (e: CustomEvent<SlicePointerDetail>) => {
  if (modeSelect.value !== 'wand') return
  if (e.detail.pointerEvent.buttons !== 0) return
  // No preview while fills are queued: a click then queues a fill at its own
  // seed, so a preview would show a region the click does not apply.
  if (pendingFills) return

  const seed = e.detail.voxel as [number, number, number]
  const sliceType = e.detail.sliceType

  // A bounded wand fills its box on the transfer worker. An unbounded one can
  // reach the whole volume, where the shared worker saves the copies.
  const wantsShared = !useTransferCb.checked && !wandIsBounded()
  if (wantsShared) initSharedIfNeeded()
  if (wantsShared && sharedReady) {
    runPreviewShared(seed, sliceType)
  } else {
    runPreviewWorker(seed, sliceType)
  }
})

ctx.on('slicePointerUp', (e: CustomEvent<SlicePointerDetail>) => {
  if (modeSelect.value !== 'wand') return
  if (e.detail.pointerEvent.button !== 0) return

  const seed = e.detail.voxel as [number, number, number]
  const sliceType = e.detail.sliceType
  const dr = ctx.drawing
  const bg = ctx.backgroundVolume

  if (shownPreview) {
    // Commit the preview on screen: the drawing may hold a newer one not yet
    // rendered. Put the pre-preview bitmap back, push the undo snapshot, then
    // apply the preview, so Undo reverts it.
    if (dr?.bitmap) {
      const kept = shownPreview
      clearPreview()
      dr.pushUndo()
      if (kept instanceof Uint8Array) {
        dr.update(kept)
        committedBitmap = kept
        if (wandShared) wandShared.updateCommitted(committedBitmap)
        sharedStale = false
      } else {
        dr.updateRegion(kept.box, kept.voxels)
        commitRegion(kept)
      }
      status.textContent = status.textContent
        .replace('Preview:', 'Applied:')
        .replace(/ \u2014 click to apply/, '')
    }
    return
  }

  // Fallback: no preview on screen (fast click) — run via worker
  if (!dr || !bg) return
  const opts = buildWandOptions(sliceType)
  if (!opts) return
  const gen = drawingGen
  const t0 = performance.now()
  clearPreview()
  ++pendingFills
  status.textContent = 'Applying\u2026'
  const fill = async () => {
    try {
      if (gen !== drawingGen || !committedBitmap) return
      const region = await magicWandRegion(
        seed,
        // Read once the fill before this one has committed.
        committedBitmap,
        dr.dims,
        (box) => bg.imgRASRegion(box),
        opts,
        dr.voxelSizeMM,
      )
      if (gen !== drawingGen || !region) return
      dr.pushUndo() // one snapshot per applied fill, so Undo reverts it
      dr.updateRegion(region.box, region.voxels)
      commitRegion(region)
      const elapsed = (performance.now() - t0).toFixed(1)
      status.textContent = formatStatus(
        'Applied',
        region.result,
        seed,
        elapsed,
        'worker',
      )
    } catch (err) {
      if (gen === drawingGen) status.textContent = `Fill failed: ${err}`
    } finally {
      --pendingFills
    }
  }
  fillQueue = fillQueue.then(fill, fill) // a failed fill must not stall the rest
})

ctx.on('slicePointerLeave', () => clearPreview())

// The two workers keep different previews: start clean on a switch.
useTransferCb.onchange = () => clearPreview()
