import { renderCredit } from '@niivue/demo-kit/credit'
import type { NVSlidePoint, SlideTileSource, SlideView } from '@niivue/niivue'
import {
  attachSlideLens,
  createSlideView,
  DRAG_MODE,
  formatSlideSample,
  isRgbSlide,
  linkSlideViews,
  NVSlide,
  slideStatsSummary,
} from '@niivue/niivue'
// Optional: drop these calls to lose the minimap, the HUD and the channel
// panel (they are NiiVue's uikit widgets).
import {
  attachSlideChannelPanel,
  attachSlideHud,
  attachSlideMinimap,
  attachSlidePlaneControl,
} from '@niivue/niivue/uikit'
import {
  type FitsSlideSource,
  openSlide,
  type SlideCandidate,
} from '@niivue/nv-ext-tile/open'
import { attachTools } from './annotate'
import { droppedFiles } from './drop'
import {
  credits,
  group,
  listUrl,
  sourceGroups,
  startPages,
  tiffPool,
} from './sources'
import { attachStretch } from './stretch'

const filesInput = document.getElementById('files') as HTMLInputElement
const folderInput = document.getElementById('folder') as HTMLInputElement
const slideSelect = document.getElementById('slides') as HTMLSelectElement
const seriesLabel = document.getElementById('series') as HTMLSpanElement
const seriesAt = document.getElementById('seriesAt') as HTMLInputElement
const sourceSelect = document.getElementById('source') as HTMLSelectElement
const customDialog = document.getElementById(
  'customDialog',
) as HTMLDialogElement
const customUrl = document.getElementById('customUrl') as HTMLInputElement
const customCancel = document.getElementById(
  'customCancel',
) as HTMLButtonElement
const levelSelect = document.getElementById('level') as HTMLSelectElement
const status = document.getElementById('status') as HTMLSpanElement
const footer = document.querySelector('footer') as HTMLElement
const spinner = document.getElementById('spinner') as HTMLSpanElement
// The status line shares the bar with the credit or readout; an error takes
// the whole bar (CSS) until the next open. `detail` joins the text in the tooltip.
function say(text: string, detail = '', isError = false): void {
  if (status.textContent !== text) status.textContent = text
  status.title = [text, detail].filter(Boolean).join('\n')
  footer.classList.toggle('error', isError)
}
const message = (err: unknown) =>
  err instanceof Error ? err.message : String(err)
const iccToggle = document.getElementById('icc') as HTMLInputElement
const hud = document.getElementById('hud') as HTMLDivElement
const hudBox = document.getElementById('hudBox') as HTMLDivElement
const hudToggle = document.getElementById('hudToggle') as HTMLInputElement
const gridToggle = document.getElementById('grid') as HTMLInputElement
const scaleBarToggle = document.getElementById('scaleBar') as HTMLInputElement
const backendSelect = document.getElementById('backend') as HTMLSelectElement
const aaToggle = document.getElementById('aa') as HTMLInputElement
const hidpiToggle = document.getElementById('hidpi') as HTMLInputElement
const filterSelect = document.getElementById('filter') as HTMLSelectElement
const backgroundSelect = document.getElementById(
  'background',
) as HTMLSelectElement
const credit = document.getElementById('credit') as HTMLDivElement
const readout = document.getElementById('readout') as HTMLOutputElement
const drag2Select = document.getElementById('drag2') as HTMLSelectElement
const channelsPanel = document.getElementById('channels') as HTMLElement
const minimapToggle = document.getElementById('minimap') as HTMLInputElement
const compareSelect = document.getElementById('compare') as HTMLSelectElement
const lensOption = document.getElementById('lensOption') as HTMLOptionElement
let compareCanvas = document.getElementById('canvas2') as HTMLCanvasElement
const compareChannels = document.getElementById('channels2') as HTMLElement

// Backend and AA are fixed when the canvas context is made, so changing them
// reloads the page with ?backend= / ?aa=.
const params = new URLSearchParams(location.search)
// WebKit (Safari, every iOS browser) misrenders with anti-aliasing on.
const isWebKit =
  /AppleWebKit/.test(navigator.userAgent) &&
  !/Chrome|Chromium|Edg\//.test(navigator.userAgent)
const antialias = params.get('aa') ? params.get('aa') === 'on' : !isWebKit
// Menu state: set on a pick, restored from `shown` if the pick fails.
let current = '' // the menu value of what is open or opening
let currentLabel = ''
// What the Series menu lists: the slides of the local files, or of a IIIF
// manifest or collection, and the lists of the collections around it.
let indexed: SlideCandidate[] = []
let above: SlideCandidate[][] = []
let indexNote = '' // kept in the status line while an indexed slide is open
let skippedNote = '' // and the skipped files, in its tooltip
let lastFiles: File[] = []
// The source of the slide on screen; the menu can be on a list none is open from.
let onScreen: string | undefined
function reloadWith(name: string, value: string): void {
  const url = new URL(location.href)
  url.searchParams.set(name, value)
  // Keep the slide on screen (not a pending pick); local files cannot survive a reload.
  const source = onScreen ?? shown.value
  url.searchParams.set('url', source === 'local' ? '' : source)
  location.href = url.href
}
backendSelect.onchange = () => reloadWith('backend', backendSelect.value)
aaToggle.onchange = () => reloadWith('aa', aaToggle.checked ? 'on' : 'off')

// One view for every slide: WebGPU unless ?backend=webgl2 or no adapter.
let hover: NVSlidePoint | null = null
const view = await createSlideView(
  document.getElementById('canvas') as HTMLCanvasElement,
  {
    backend: params.get('backend') === 'webgl2' ? 'webgl2' : 'webgpu',
    antialias,
    hidpi: hidpiToggle.checked,
    overlayStyle: { isRulerVisible: scaleBarToggle.checked },
    // Middle drag pans, right drag zooms to a box, the wheel zooms; the gesture
    // menu sets the left drag.
    controller: {
      secondaryDragMode: DRAG_MODE.roiSelection,
      onHover: (point) => {
        hover = point
        showReadout()
      },
    },
    onRender: afterRender,
  },
)
const { renderer } = view
const requestRender = view.requestRender
backendSelect.value = view.backend
aaToggle.checked = antialias
// The toggles below reach the compare pane too.
const views = (): SlideView[] => (compare ? [view, compare.view] : [view])
hidpiToggle.addEventListener('change', () => {
  for (const v of views()) v.hidpi = hidpiToggle.checked
})
scaleBarToggle.addEventListener('change', () => {
  view.overlayStyle = { isRulerVisible: scaleBarToggle.checked }
  // The lens shows through the main view's bar.
  if (compare && compareSelect.value !== 'lens')
    compare.view.overlayStyle = { isRulerVisible: scaleBarToggle.checked }
})
// Outlines each drawn tile; fires 'change', which redraws.
gridToggle.addEventListener('change', () => {
  for (const v of views()) v.slide?.setTileGridVisible(gridToggle.checked)
})
const applyDisplay = (v: SlideView) => {
  v.renderer.isNearestInterpolation = filterSelect.value === 'nearest'
  // Blue is the light theme's --nv-accent, #264a68.
  const [r, g, b] = backgroundSelect.value.split(' ').map((v) => +v / 255)
  v.renderer.clearColor = [r, g, b]
  // Also behind missing pixels, unless the slide states its own colour.
  if (v.slide && !v.slide.manifest.backgroundColor)
    v.slide.backgroundColor = [r, g, b, 1]
  v.requestRender()
}
for (const select of [filterSelect, backgroundSelect])
  select.addEventListener('change', () => views().forEach(applyDisplay))
const applyRightDrag = () => {
  for (const v of views())
    if (v.controller)
      v.controller.secondaryDragMode = Number(drag2Select.value) as DRAG_MODE
}
drag2Select.addEventListener('change', applyRightDrag)
document.getElementById('fit')?.addEventListener('click', () => view.fit())
let detachMinimap: (() => void) | null = null
const syncMinimap = () => {
  detachMinimap?.()
  detachMinimap = minimapToggle.checked
    ? attachSlideMinimap(view, { corner: 'top-right' })
    : null
}
minimapToggle.addEventListener('change', syncMinimap)
syncMinimap()
const themeSelect = document.getElementById('theme') as HTMLSelectElement
themeSelect.addEventListener('change', () => {
  document.documentElement.style.colorScheme = themeSelect.value
})
// A press outside the View menu closes it: it covers the view's corner.
const viewMenu = document.getElementById('viewMenu') as HTMLDetailsElement
addEventListener('pointerdown', (e) => {
  if (!viewMenu.contains(e.target as Node)) viewMenu.open = false
})
// The last requests under the HUD text, newest right, coloured by outcome.
const requestLog = Array.from({ length: 24 }, () =>
  document.createElement('span'),
)
document.getElementById('rangeLog')?.append(...requestLog)
view.addRenderListener(() => {
  if (hud.hidden) return
  const events = view.slide?.stats.lastRequests ?? []
  for (const [i, span] of requestLog.entries())
    span.className = events[events.length - requestLog.length + i]?.status ?? ''
})
attachSlideHud(view, hud, (slide, s) => [
  [
    'backend',
    `${view.backend === 'webgpu' ? 'WebGPU' : 'WebGL2'}${antialias ? ' AA' : ''}, ${filterSelect.value}, ${s.devicePixelRatio}x`,
  ],
  ...slideStatsSummary(slide, s),
])
attachSlideChannelPanel(view, channelsPanel)
attachSlidePlaneControl(view, document.getElementById('planes') as HTMLElement)

// The values under the pointer, from resident tiles (refined as tiles land),
// in place of the credit while hovering.
let skyAt: FitsSlideSource['skyAt'] | null = null // the slide's, when it has one
function showReadout(): void {
  const slide = view.slide
  const sample =
    slide && hover
      ? formatSlideSample(hover.x, hover.y, slide.sampleAt(hover.x, hover.y))
      : ''
  const sky = sample && hover && skyAt?.(hover.x, hover.y)
  readout.value = sky
    ? `${sample} RA ${sky[0].toFixed(5)}° Dec ${sky[1].toFixed(5)}°`
    : sample
  readout.title = readout.value
  readout.hidden = !readout.value
  credit.hidden = !readout.hidden
}

// A lens differs from the view beneath it only by its channel set, so an RGB
// slide (one colour image) has nothing to show in one; the item says why.
function syncCompareModes(slide: NVSlide): void {
  lensOption.disabled = isRgbSlide(slide.manifest) || slide.channels.length < 2
  lensOption.text = lensOption.disabled ? 'lens (multichannel slides)' : 'lens'
  if (lensOption.selected && lensOption.disabled) compareSelect.value = 'single'
}

const stretch = attachStretch(
  view,
  document.getElementById('stretch') as HTMLSelectElement,
)
view.addRenderListener(stretch.sync)

function afterRender(): void {
  // HiDPI is offered only on a HiDPI display (another monitor, browser zoom).
  hidpiToggle.disabled = window.devicePixelRatio <= 1
  if (hover) showReadout()
  // Failures stay visible with the HUD off; an open in progress owns the status.
  const failures = view.slide?.stats.failures
  if (!opening && failures)
    say(`${indexNote}${failures} tiles failed`, skippedNote)
}

const slideOptions = () => ({
  colorManagement: iccToggle.checked,
  showTileGrid: gridToggle.checked,
})

hudToggle.addEventListener('change', () => {
  hudBox.hidden = hud.hidden = !hudToggle.checked
  requestRender()
})
// On a phone the panels would cover the slide: they start closed.
if (innerWidth < 600) {
  hudToggle.click()
  channelsPanel.removeAttribute('open')
}
// I (info) toggles the HUD.
addEventListener('keydown', (e) => {
  if (
    e.repeat ||
    e.key.toUpperCase() !== 'I' ||
    e.ctrlKey ||
    e.metaKey ||
    e.altKey
  )
    return
  // Checkboxes keep focus after a click; text fields and selects take keys.
  if (
    e.target instanceof Element &&
    e.target.matches('input:not([type=checkbox]), select, textarea')
  )
    return
  hudToggle.click()
})

// Opens can overlap (a slow URL, then a local file); only the latest wins.
// `opening` is non-null from a pick until its slide is shown; after a failure
// it stays set, so the error keeps the status line until the next open.
let openCount = 0
let opening: AbortController | null = null
// The menu state of the slide on screen, restored when a later pick fails.
function snapshot() {
  return {
    value: current,
    label: currentLabel,
    skipped: skippedNote,
    note: indexNote,
    files: lastFiles,
    indexed,
    above,
    series: seriesLabel.hidden,
    seriesOptions: [...slideSelect.options],
    seriesValue: slideSelect.value,
  }
}
let shown = snapshot()

function restoreMenu(): void {
  spinner.hidden = true // every failed open ends here
  // A new list that did load stays, nothing picked: its other entries may open
  // where this one did not.
  if (indexed !== shown.indexed && (above.length || indexed.length > 1))
    shown = { ...snapshot(), seriesValue: '' }
  const s = shown
  // First: removing the picked option would pick the first one.
  if (customOption.value !== s.value) customOption.remove()
  if (s.value) showCurrent(s.value, s.label)
  else sourceSelect.value = current = ''
  skippedNote = s.skipped
  indexNote = s.note
  lastFiles = s.files
  indexed = s.indexed
  above = s.above
  seriesLabel.hidden = s.series
  slideSelect.replaceChildren(...s.seriesOptions)
  slideSelect.value = s.seriesValue
  syncSeriesAt()
}

// A long menu (a book has hundreds of canvases) takes a typed position too.
function syncSeriesAt(): void {
  seriesAt.hidden = indexed.length <= 50
  seriesAt.max = String(indexed.length)
  const at = slideSelect.selectedIndex - (above.length ? 1 : 0)
  seriesAt.value = at < 0 ? '' : String(at + 1)
}

// Lists slides in the Series menu, the first picked; `pick` -1 for none.
function listSeries(candidates: SlideCandidate[], pick = 0): void {
  indexed = candidates
  slideSelect.replaceChildren(
    ...(above.length ? [new Option('Back to the collection', 'back')] : []),
    ...candidates.map(
      (c, i) => new Option(c.slide ? describe(c.slide) : c.label, String(i)),
    ),
  )
  slideSelect.value = String(pick)
  seriesLabel.hidden = pick >= 0 && slideSelect.length < 2
  syncSeriesAt()
}

// The slide on show: the compare view opens its own copy (a source serves one
// slide).
let shownSlide: SlideCandidate | null = null

// A slide for a loaded source; a source NVSlide rejects is disposed.
function slideFor(next: SlideTileSource): NVSlide {
  try {
    return NVSlide.fromSource(next, slideOptions())
  } catch (err) {
    next.dispose?.()
    throw err
  }
}

// Side by side or lens (Avivator): a second, linked view of the same slide
// with its own channels, synced in physical units.
let compare: { view: SlideView; detach: () => void } | null = null
let compareCount = 0
let compareAbort: AbortController | null = null
const tools = attachTools(view, views)
// Runs one at a time: two starts on one canvas would share its context.
let compareChain = Promise.resolve()
function syncCompare(): Promise<void> {
  const id = ++compareCount
  tools.setComparing(compareSelect.value !== 'single')
  compareAbort?.abort()
  const abort = new AbortController()
  compareAbort = abort
  compareChain = compareChain
    .then(() => runCompare(id, abort.signal))
    .catch((err) => console.error(err))
  return compareChain
}
async function runCompare(id: number, signal: AbortSignal): Promise<void> {
  if (id !== compareCount) return
  compare?.detach()
  compare?.view.destroy()
  compare = null
  const mode = compareSelect.value
  const main = document.querySelector('main') as HTMLElement
  // Shown only once attached: an unclipped lens canvas would cover the view
  // and take its input, a failed side pane would sit dead.
  const hide = (): void => {
    main.dataset.compare = 'single'
    compareCanvas.hidden = true
    compareChannels.hidden = true
  }
  hide()
  if (mode === 'single' || !shownSlide) return
  const shownNow = shownSlide
  const second = await createSlideView(compareCanvas, {
    backend: view.backend,
    antialias,
    hidpi: hidpiToggle.checked,
    // The lens shows through the main view's scale bar, not its own.
    overlayStyle: { isRulerVisible: mode !== 'lens' && scaleBarToggle.checked },
    controller: mode === 'lens' ? false : {},
  }).catch((err) => {
    console.error(err)
    return null
  })
  // This attempt failed, not a newer one: Compare goes back to off.
  const giveUp = (err?: unknown): void => {
    hide()
    if (id !== compareCount) return
    compareSelect.value = 'single'
    tools.setComparing(false)
    say(`Compare view: ${err ? message(err) : 'it could not start'}`)
  }
  if (!second) return giveUp()
  // A failed WebGPU start can hand back a fresh canvas.
  compareCanvas = second.canvas
  if (id !== compareCount) {
    second.destroy()
    return hide()
  }
  try {
    const slide = slideFor(await shownNow.open(signal))
    slide.setLevelChoice(levelChoice())
    // No fit: the link puts it where the main view is.
    second.setSlide(slide, { fit: false })
    applyDisplay(second)
    if (id !== compareCount) throw new Error('superseded')
  } catch (err) {
    second.destroy()
    return giveUp(err)
  }
  const unlink =
    mode === 'lens'
      ? attachSlideLens(view, second)
      : linkSlideViews([view, second])
  main.dataset.compare = mode
  compareCanvas.hidden = false
  second.requestRender()
  // An earlier attempt's error, now out of date.
  if (status.textContent?.startsWith('Compare view:'))
    say(indexNote, skippedNote)
  const removePanel = attachSlideChannelPanel(second, compareChannels)
  compare = {
    view: second,
    detach: () => {
      unlink()
      removePanel()
    },
  }
  tools.apply()
  applyRightDrag()
}
compareSelect.addEventListener('change', () => void syncCompare())

async function open(
  pick: (signal: AbortSignal) => Promise<SlideCandidate>,
): Promise<void> {
  const id = ++openCount
  opening?.abort()
  opening = new AbortController()
  const { signal } = opening
  say('Opening...')
  spinner.hidden = false
  try {
    const picked = await pick(signal)
    const next = await picked.open(signal)
    if (id !== openCount) {
      next.dispose?.()
      return
    }
    // Build the replacement before releasing the slide on screen, so a source
    // NVSlide rejects leaves the current slide showing. The slide owns (and
    // disposes) its source; the view owns the slide.
    const nextSlide = slideFor(next)
    view.setSlide(nextSlide)
    applyDisplay(view)
    skyAt = (next as Partial<FitsSlideSource>).skyAt ?? null
    tools.clear()
    syncCompareModes(nextSlide)
    shownSlide = picked
    // Always: it also supersedes a compare still opening for the last slide
    // (a dropped lens resets the menu without a change event).
    void syncCompare()
    renderCredit(credit, credits.get(current) ?? nextSlide.manifest.attribution)
    opening = null
    spinner.hidden = true
    onScreen = current
    shown = snapshot()
    say(indexNote, skippedNote) // slide stats are in the HUD
    levelSelect.replaceChildren(
      new Option('auto LOD', 'auto'),
      ...nextSlide.manifest.levels.map(
        (l) =>
          new Option(`L${l.index} ${l.width}x${l.height}`, String(l.index)),
      ),
    )
  } catch (err) {
    if (id !== openCount) return
    console.error(err)
    restoreMenu()
    say(message(err), '', true)
  }
}

// Nothing on show: the menus name a new input, so the last slide must not stay.
function closeSlide(): void {
  view.setSlide(null)
  hud.textContent = '' // it redraws only with a slide
  skyAt = null
  tools.clear()
  shownSlide = null
  void syncCompare()
  renderCredit(credit, undefined)
  levelSelect.replaceChildren(new Option('auto LOD', 'auto'))
  onScreen = current
  shown = snapshot()
}

// DICOM-WSI files: index the headers (no pixel data), list the slides, open one.
const SYNTAX: Record<string, string> = {
  '1.2.840.10008.1.2.4.50': 'JPEG',
  '1.2.840.10008.1.2.4.51': 'JPEG',
  '1.2.840.10008.1.2.4.80': 'JPEG-LS',
  '1.2.840.10008.1.2.4.81': 'JPEG-LS',
  '1.2.840.10008.1.2.4.90': 'JPEG 2000',
  '1.2.840.10008.1.2.4.91': 'JPEG 2000',
}
function openIndexed(i: number): void {
  const candidate = indexed[i]
  if (candidate) void open((signal) => enter(candidate, signal))
}
// The index of a list's `page`, 0 for a list of lists or past its end.
const startAt = (list: SlideCandidate[], page: number) =>
  list[0]?.list || !list[page - 1] ? 0 : page - 1
// A member of a collection lists its own slides, and shows `page` of them.
async function enter(
  candidate: SlideCandidate,
  signal: AbortSignal,
  page = 1,
): Promise<SlideCandidate> {
  let c = candidate
  while (c.list) {
    const inner = await c.list(signal)
    signal.throwIfAborted()
    above = [...above, indexed]
    const at = startAt(inner, page)
    listSeries(inner, at)
    c = inner[at] as SlideCandidate
  }
  return c
}
const describe = (s: NonNullable<SlideCandidate['slide']>) => {
  const l0 = s.levels[0]
  const frames = s.levels.reduce((n, l) => n + l.frames.offset.length, 0)
  const holes = s.levels.reduce((n, l) => n + l.holes, 0)
  const syntax = s.instances[0]?.transferSyntax ?? ''
  return `${s.container ?? s.series.slice(-12)} path ${s.opticalPath} z ${s.focalPlane}: ${s.levels.length} levels, ${l0?.width}x${l0?.height}, ${SYNTAX[syntax] ?? syntax}, ${l0?.sparse ? 'sparse' : 'full'}, ${frames} frames, ${holes} holes`
}

// Custom files: tiled TIFFs and the files of DICOM-WSI slides, listed together.
async function openFiles(files: File[]): Promise<void> {
  const first = files[0]
  if (!first) return
  showCurrent(
    'local',
    files.length === 1 ? first.name : `${files.length} files`,
  )
  // Take an open generation (and own the status) before listing, so a newer
  // pick wins the await and aborts the indexing.
  const id = ++openCount
  opening?.abort()
  opening = new AbortController()
  say('Opening...')
  spinner.hidden = false
  try {
    const t0 = performance.now()
    const {
      candidates,
      index,
      skipped: others = [],
    } = await openSlide(files, {
      pool: tiffPool(),
      signal: opening.signal,
      onProgress: (done, total) => {
        if (id === openCount) say(`Indexing ${done}/${total} files...`)
      },
    })
    if (id !== openCount) return
    const ms = performance.now() - t0
    const skipped = [
      ...(index?.skipped ?? []).map((k) => `${k.file}: ${k.reason}`),
      ...others.map((k) => `${k.label}: ${k.reason}`),
    ]
    if (!candidates.length) {
      restoreMenu()
      say(
        `No slide in ${files.length} files (${skipped.length} skipped).`,
        skipped.join('\n'),
        true,
      )
      return
    }
    // A label photo can name the patient: it opens only when picked.
    const pick = candidates.findIndex((c) => !c.isLabel)
    listSeries(candidates, pick)
    if (index) seriesLabel.hidden = false
    skippedNote = skipped.join('\n')
    if (index)
      indexNote = `Indexed in ${ms.toFixed(0)} ms (${skipped.length} files skipped). `
    else if (skipped.length) indexNote = skippedText(skipped.length)
    // Every candidate keeps the listing signal, so it is never aborted from here.
    opening = null
    if (pick >= 0) return openIndexed(pick)
    closeSlide()
    opening = new AbortController() // keeps the status below
    spinner.hidden = true
    say(
      'Only a label photo opens, which can name the patient. Pick it to see it.',
      skippedNote,
    )
  } catch (err) {
    if (id !== openCount) return
    console.error(err)
    restoreMenu()
    say(message(err), '', true)
  }
}
for (const input of [filesInput, folderInput])
  input.addEventListener('change', () => {
    const files = [...(input.files ?? [])]
    input.value = '' // so the same files can be picked again
    if (!files.length) return
    lastFiles = files
    void openFiles(files)
  })
// Drop files or folders anywhere on the page: the same path as Custom files.
const dropZone = document.querySelector('main') as HTMLElement
const dragsFiles = (e: DragEvent) => e.dataTransfer?.types.includes('Files')
for (const type of ['dragenter', 'dragover'] as const)
  document.addEventListener(type, (e) => {
    if (!dragsFiles(e)) return
    e.preventDefault() // allows the drop
    dropZone.classList.add('drop')
  })
document.addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) dropZone.classList.remove('drop') // left the window
})
document.addEventListener('drop', async (e) => {
  if (!e.dataTransfer || !dragsFiles(e)) return
  e.preventDefault()
  dropZone.classList.remove('drop')
  // Claim the open generation now: an open started while the folder is walked
  // is newer and wins, so a slow walk must not replace it (or its status).
  const id = ++openCount
  let failure = 'Drop had no files'
  const files = await droppedFiles(e.dataTransfer).catch((err) => {
    failure = `Drop failed: ${message(err)}`
    return []
  })
  if (id !== openCount) return
  if (!files.length) {
    // This drop claimed the generation, so it ends the open it superseded.
    opening?.abort()
    restoreMenu()
    say(failure, '', true)
    return
  }
  lastFiles = files
  void openFiles(files)
})
iccToggle.addEventListener('change', () => {
  // Fires 'change', which redraws.
  for (const v of views())
    if (v.slide) v.slide.colorManagement = iccToggle.checked
})
const levelChoice = () =>
  levelSelect.value === 'auto' ? ('auto' as const) : Number(levelSelect.value)
levelSelect.addEventListener('change', () => {
  for (const v of views()) v.slide?.setLevelChoice(levelChoice())
})
slideSelect.addEventListener('change', () => {
  if (slideSelect.value === 'back') {
    if (opening) {
      // Back gives up on what is still loading.
      openCount++
      opening.abort()
      opening = null
      restoreMenu()
      say(indexNote, skippedNote)
    }
    const list = above.at(-1) ?? []
    above = above.slice(0, -1)
    return listSeries(list, -1) // the slide stays until one is picked
  }
  syncSeriesAt()
  openIndexed(Number(slideSelect.value))
})
seriesAt.addEventListener('change', () => {
  const i = Number(seriesAt.value) - 1
  if (!indexed[i]) return syncSeriesAt()
  slideSelect.value = String(i)
  openIndexed(i)
})

// Shows what is open when it is not a listed slide: a custom URL or local files.
const customOption = new Option()
const customUrlOption = new Option('Custom URL...', 'custom-url')
sourceSelect.replaceChildren(
  ...sourceGroups,
  group('Custom', [
    customUrlOption,
    new Option('Custom files...', 'custom-files'),
    new Option('Custom folder...', 'custom-folder'),
  ]),
)
// Picks what the menu shows and resets the previous pick's notes.
function showCurrent(value: string, label: string): void {
  current = value
  currentLabel = label
  sourceSelect.value = value
  // Every local pick has the value 'local', so relabel the option it reuses.
  if (sourceSelect.value !== value || customOption.value === value) {
    customOption.value = value
    customOption.text = `${label} (custom)`
    customUrlOption.before(customOption)
    sourceSelect.value = value
  }
  seriesLabel.hidden = true
  indexed = []
  above = []
  indexNote = ''
  skippedNote = ''
}

const skippedText = (n: number) =>
  `${n} ${n > 1 ? 'entries' : 'entry'} skipped. `

const openUrl = (url: string) => {
  showCurrent(url, url.replace(/\/+$/, '').split('/').pop() || url)
  const page = startPages.get(url) ?? 1
  // Inside the pick, so a malformed URL is reported in the status line.
  return open(async (signal) => {
    // The listed slides keep the signal they were listed with, and stay in the
    // menu after this open ends: it aborts the listing only.
    const listing = new AbortController()
    const stop = () => listing.abort()
    signal.addEventListener('abort', stop)
    const { candidates, skipped = [] } = await listUrl(url, {
      signal: listing.signal,
    })
    signal.removeEventListener('abort', stop)
    signal.throwIfAborted()
    const at = startAt(candidates, page)
    listSeries(candidates, at)
    skippedNote = skipped.map((k) => `${k.label}: ${k.reason}`).join('\n')
    if (skipped.length) indexNote = skippedText(skipped.length)
    return enter(candidates[at] as SlideCandidate, signal, page)
  })
}
sourceSelect.addEventListener('change', () => {
  const value = sourceSelect.value
  if (value === 'custom-files' || value === 'custom-folder') {
    const input = value === 'custom-files' ? filesInput : folderInput
    input.click()
    sourceSelect.value = current // a pick updates it; a cancel leaves it
    return
  }
  if (value === 'local') return void openFiles(lastFiles)
  if (value !== 'custom-url') return void openUrl(value)
  customUrl.value = current === 'local' ? '' : current
  // Escape closes without setting returnValue, so clear the last one.
  customDialog.returnValue = ''
  customDialog.showModal()
  customUrl.select()
})
// Cancel closes without a returnValue, so Enter in the URL field opens.
customCancel.addEventListener('click', () => customDialog.close())
customDialog.addEventListener('close', () => {
  if (customDialog.returnValue === 'open') void openUrl(customUrl.value)
  else sourceSelect.value = current // cancelled: show what is open
})

// ?bench exposes the view to bench/run.mjs (apps/demo-ext-tile/README.md).
if (params.has('bench'))
  Object.assign(window, {
    nvBench: {
      slide: () => view.slide,
      renderer,
      screen: view.screen,
      openUrl,
      requestRender,
      compare: () => compare?.view.slide ?? null,
    },
  })
// Default slide so the Pages demo is not empty; ?url= (empty) starts blank.
const startUrl = params.get('url') ?? sourceSelect.options[0]?.value ?? ''
if (startUrl) void openUrl(startUrl)
else sourceSelect.value = ''
