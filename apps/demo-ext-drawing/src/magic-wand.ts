/**
 * Example: Magic Wand (click-to-segment) using @niivue/nv-ext-drawing
 * and the NiiVue extension context.
 *
 * Default backend is SharedArrayBuffer (no copy to or from the worker). It
 * needs a cross-origin isolated page (COOP/COEP headers): the dev server
 * sends them, GitHub Pages cannot, so there the demo uses the transfer-based
 * Web Worker. Check "Transfer" to use that worker anyway.
 *
 * All coordinate picking is handled by the extension context's
 * slicePointerMove / slicePointerUp events — no manual hit-testing.
 */
import type { NVExtensionEventMap } from '@niivue/niivue'
import NiiVue from '@niivue/niivue'
import {
  type Connectivity,
  type MagicWandResult,
  MagicWandShared,
  magicWand as magicWandWorker,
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
    if (wandShared && committedBitmap)
      wandShared.updateCommitted(committedBitmap)
    initSharedIfNeeded()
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
  ctx.drawUndo()
  snapshotCommitted()
  if (wandShared && committedBitmap) wandShared.updateCommitted(committedBitmap)
  clearPreview()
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
  drawnPreview = shownPreview = null
  status.textContent = 'Drawing cleared.'
}

sliceTypeSelect.onchange = () => {
  nv.sliceType = parseInt(sliceTypeSelect.value, 10)
}

// ---------------------------------------------------------------------------
// Preview state
// ---------------------------------------------------------------------------

let committedBitmap: Uint8Array | null = null
let previewGen = 0
// The preview in the drawing, and the one a frame has rendered: a click
// commits only what the user has seen.
let drawnPreview: Uint8Array | null = null
let shownPreview: Uint8Array | null = null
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

// ---------------------------------------------------------------------------
// SharedArrayBuffer — default backend (initialized eagerly on wand mode)
// ---------------------------------------------------------------------------

let wandShared: MagicWandShared | null = null
let sharedReady = false

async function initSharedIfNeeded() {
  if (wandShared) return
  if (typeof SharedArrayBuffer === 'undefined') {
    status.textContent =
      'Zero-copy needs a cross-origin isolated page (COOP/COEP headers); using the transfer worker.'
    useTransferCb.checked = true
    useTransferCb.disabled = true
    return
  }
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

  await wandShared.ready
  sharedReady = true
  status.textContent = 'Ready \u2014 hover to preview, click to apply.'
}

// Initialize shared worker immediately (wand mode is the default)
initSharedIfNeeded()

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
  if (!drawnPreview) return
  drawnPreview = shownPreview = null
  const dr = ctx.drawing
  if (dr?.bitmap && committedBitmap) {
    dr.update(committedBitmap)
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

// --- SharedArrayBuffer (zero-copy, default) ---

async function runPreviewShared(
  seed: [number, number, number],
  sliceType: number,
) {
  if (!wandShared) return
  const opts = buildWandOptions(sliceType)
  if (!opts) return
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
function showPreview(bitmap: Uint8Array, text: string, requestedAt: number) {
  ctx.drawing?.update(bitmap)
  drawnPreview = bitmap
  // rAF callbacks run in order, and update() has already queued (or found)
  // NiiVue's frame, so this runs after the frame that uploads the bitmap.
  requestAnimationFrame(() => {
    if (drawnPreview !== bitmap) return
    shownPreview = bitmap
    status.textContent = text
    timing.textContent = `Preview drawn ${(performance.now() - requestedAt).toFixed(0)} ms after the pointer moved`
  })
}

// --- Transfer-based worker (fallback) ---

async function runPreviewWorker(
  seed: [number, number, number],
  sliceType: number,
) {
  const dr = ctx.drawing
  const bg = ctx.backgroundVolume
  if (!dr || !bg?.imgRAS) return
  const opts = buildWandOptions(sliceType)
  if (!opts) return
  const gen = ++previewGen
  const bitmapToSend = committedBitmap
    ? new Uint8Array(committedBitmap)
    : new Uint8Array(dr.bitmap.length)
  const t0 = performance.now()
  const { bitmap, result } = await magicWandWorker(
    seed,
    bitmapToSend,
    dr.dims,
    bg.imgRAS,
    opts,
    dr.voxelSizeMM,
  )
  const elapsed = (performance.now() - t0).toFixed(1)
  if (gen !== previewGen) return
  showPreview(
    bitmap,
    formatStatus('Preview', result, seed, elapsed, 'worker'),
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

  if (!useTransferCb.checked && sharedReady) {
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
      const previewBitmap = shownPreview
      clearPreview()
      dr.pushUndo()
      dr.update(previewBitmap)
      committedBitmap = previewBitmap
      if (wandShared) wandShared.updateCommitted(committedBitmap)
      status.textContent = status.textContent
        .replace('Preview:', 'Applied:')
        .replace(/ \u2014 click to apply/, '')
    }
    return
  }

  // Fallback: no preview on screen (fast click) — run via worker
  if (!dr || !bg?.imgRAS) return
  const opts = buildWandOptions(sliceType)
  if (!opts) return
  const image = bg.imgRAS
  const gen = drawingGen
  const t0 = performance.now()
  clearPreview()
  ++pendingFills
  status.textContent = 'Applying\u2026'
  const fill = async () => {
    try {
      if (gen !== drawingGen) return
      const { bitmap, result } = await magicWandWorker(
        seed,
        // Taken once the fill before this one has committed.
        committedBitmap
          ? new Uint8Array(committedBitmap)
          : new Uint8Array(dr.bitmap.length),
        dr.dims,
        image,
        opts,
        dr.voxelSizeMM,
      )
      if (gen !== drawingGen) return
      dr.pushUndo() // one snapshot per applied fill, so Undo reverts it
      dr.update(bitmap)
      committedBitmap = bitmap
      if (wandShared) wandShared.updateCommitted(bitmap)
      const elapsed = (performance.now() - t0).toFixed(1)
      status.textContent = formatStatus(
        'Applied',
        result,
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
