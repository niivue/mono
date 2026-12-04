/**
 * Example: Magic Wand (click-to-segment) using @niivue/nv-ext-drawing
 * and the NiiVue extension context.
 *
 * Default backend is SharedArrayBuffer (zero-copy). It needs a cross-origin
 * isolated page (COOP/COEP headers): the dev server sends them, GitHub Pages
 * cannot, so there the demo uses the transfer-based Web Worker. Check
 * "Transfer" to use that worker anyway.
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

function $<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id)
  if (!el) throw new Error(`Element #${id} not found`)
  return el as T
}

// --- UI refs ---
const status = $('status')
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
  nv.drawIsEnabled = !isWand
  if (isWand) {
    snapshotCommitted()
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

await nv.attachToCanvas($<HTMLCanvasElement>('gl1'))
await nv.loadVolumes([{ url: '/volumes/mni152.nii.gz' }])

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
  ctx.drawUndo()
  snapshotCommitted()
  if (wandShared && committedBitmap) wandShared.updateCommitted(committedBitmap)
  clearPreview()
}

clearBtn.onclick = () => {
  ctx.closeDrawing()
  ctx.createEmptyDrawing()
  if (modeSelect.value === 'wand') nv.drawIsEnabled = false
  if (wandShared) {
    wandShared.dispose()
    wandShared = null
    sharedReady = false
  }
  snapshotCommitted()
  previewActive = false
  status.textContent = 'Drawing cleared.'
}

sliceTypeSelect.onchange = () => {
  nv.sliceType = parseInt(sliceTypeSelect.value, 10)
}

// ---------------------------------------------------------------------------
// Preview state
// ---------------------------------------------------------------------------

let committedBitmap: Uint8Array | null = null
let previewActive = false
let previewGen = 0
let transferPreview: Uint8Array | null = null // last transfer-worker preview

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

  // Point niivue's drawing volume at the wand's shared bitmap
  // for zero-copy rendering (the wand worker writes here directly).
  const drawVol = nv.drawingVolume
  if (drawVol) drawVol.img = wandShared.bitmap
  if (committedBitmap) wandShared.bitmap.set(committedBitmap)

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
  if (!previewActive) return
  previewActive = false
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
  if (!result) return // superseded
  if (gen !== previewGen) {
    // Superseded mid-flight, but the shared worker already wrote this preview
    // in place: put back what is on screen (a newer transfer preview or none).
    const dr = ctx.drawing
    const shown = previewActive ? transferPreview : committedBitmap
    if (dr?.bitmap && shown) dr.update(shown)
    // An older shared preview was on screen: show this one, so a click commits what is seen.
    else ctx.refreshDrawing()
    return
  }
  transferPreview = null
  previewActive = true
  ctx.refreshDrawing()
  status.textContent = formatStatus('Preview', result, seed, elapsed, 'shared')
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
  dr.update(bitmap)
  transferPreview = bitmap
  previewActive = true
  status.textContent = formatStatus('Preview', result, seed, elapsed, 'worker')
}

// ---------------------------------------------------------------------------
// Pointer event bindings
// ---------------------------------------------------------------------------

type SlicePointerDetail = NVExtensionEventMap['slicePointerMove']

ctx.on('slicePointerMove', (e: CustomEvent<SlicePointerDetail>) => {
  if (modeSelect.value !== 'wand') return
  if (e.detail.pointerEvent.buttons !== 0) return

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

  if (previewActive) {
    // Preview is already rendered — commit it. The preview bitmap is already
    // in the drawing, so to make this apply undoable put the pre-preview
    // bitmap back, push the undo snapshot, then re-apply the preview.
    if (dr?.bitmap) {
      const previewBitmap = dr.bitmap.slice()
      if (committedBitmap) dr.update(committedBitmap)
      dr.pushUndo()
      dr.update(previewBitmap)
      committedBitmap = previewBitmap
      ++previewGen // a preview still being computed must not land over the commit
      previewActive = false
      if (wandShared) wandShared.updateCommitted(committedBitmap)
      status.textContent = status.textContent
        .replace('Preview:', 'Applied:')
        .replace(/ \u2014 click to apply/, '')
    }
    return
  }

  // Fallback: no preview active (fast click) — run via worker
  if (!dr || !bg?.imgRAS) return
  const opts = buildWandOptions(sliceType)
  if (!opts) return
  const bitmapToSend = committedBitmap
    ? new Uint8Array(committedBitmap)
    : new Uint8Array(dr.bitmap.length)
  const t0 = performance.now()
  magicWandWorker(
    seed,
    bitmapToSend,
    dr.dims,
    bg.imgRAS,
    opts,
    dr.voxelSizeMM,
  ).then(({ bitmap, result }) => {
    clearPreview() // a hover preview must not land under, or over, this fill
    // The shared worker writes its preview in place before it reports back.
    if (committedBitmap) dr.update(committedBitmap)
    dr.pushUndo() // one snapshot per applied fill, so Undo reverts it
    dr.update(bitmap)
    snapshotCommitted()
    if (wandShared && committedBitmap)
      wandShared.updateCommitted(committedBitmap)
    const elapsed = (performance.now() - t0).toFixed(1)
    status.textContent = formatStatus(
      'Applied',
      result,
      seed,
      elapsed,
      'worker',
    )
  })
})

ctx.on('slicePointerLeave', () => clearPreview())
