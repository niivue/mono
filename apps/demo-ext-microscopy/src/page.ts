// What both pages do around the image: one load at a time, the Source and
// Series menus, downloads, drag and drop, credit and status.
import { renderCredit } from '@niivue/demo-kit/credit'
import { el, formatBytes } from '@niivue/demo-kit/ui'
import type { NVSlideAttribution } from '@niivue/niivue'
import { type MicroscopyImage, openMicroscopy } from '@niivue/nv-ext-microscopy'
import { DATASETS, type Dataset } from './data'

export const params = new URLSearchParams(location.search)
const source = el<HTMLSelectElement>('source')
const picker = el<HTMLInputElement>('file')
const series = el<HTMLSelectElement>('series')
const status = el('status')
const cancel = el<HTMLButtonElement>('cancel')

export const say = (text: string, isError = false) => {
  status.textContent = status.title = text
  if (isError) console.error(text)
  status.classList.toggle('error', isError)
}

/** The file on screen: its images, and its place in the Source menu. */
export interface Opened {
  value: string
  name: string
  images: MicroscopyImage[]
  hidden: number[]
  credit?: NVSlideAttribution
}
let shown: Opened | null = null
let shownImage = 0
let localFiles: File[] = []
/** Puts an image on screen and returns its status text. Set by `start`. */
let show: (file: Opened, index: number, signal: AbortSignal) => Promise<string>

// One job at a time: a new one cancels the last and waits for it to stop, so
// two loads never both change the scene.
let job = new AbortController()
let running: Promise<unknown> = Promise.resolve()
function run(label: string, work: (signal: AbortSignal) => Promise<string>) {
  job.abort()
  const mine = new AbortController()
  job = mine
  const before = running
  running = (async () => {
    await before
    if (job !== mine) return
    try {
      mine.signal.throwIfAborted()
      cancel.hidden = el('spinner').hidden = false
      say(`${label}...`)
      say(await work(mine.signal))
    } catch (e) {
      if (mine.signal.aborted) say(`${label}: cancelled`)
      else say(`${label}: ${e instanceof Error ? e.message : e}`, true)
    }
    if (job !== mine) return
    cancel.hidden = el('spinner').hidden = true
    // A failed or cancelled job leaves the last image up.
    source.value = shown?.value ?? ''
    series.value = String(shownImage)
  })()
  return running
}

async function download(url: string, signal: AbortSignal): Promise<Blob> {
  const response = await fetch(url, { signal })
  if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`)
  const total = Number(response.headers.get('content-length'))
  const parts: Uint8Array<ArrayBuffer>[] = []
  let done = 0
  const reader = response.body.getReader()
  let next = 0 // a screen reader speaks each status text
  for (;;) {
    const { value } = await reader.read()
    if (!value) return new Blob(parts)
    parts.push(value)
    done += value.length
    if (performance.now() < next) continue
    next = performance.now() + 500
    say(
      `Downloading ${formatBytes(done)}${total ? ` of ${formatBytes(total)}` : ''}`,
    )
  }
}

async function showImage(file: Opened, index: number, signal: AbortSignal) {
  say(`${file.name}: reading...`)
  const text = await show(file, index, signal)
  const isNewFile = shown !== file
  shown = file
  shownImage = index
  if (isNewFile) {
    series.replaceChildren(
      ...file.images.map(
        (each, i) => new Option(each.name || `Image ${i + 1}`, String(i)),
      ),
    )
    el('seriesLabel').hidden = file.images.length < 2
    renderCredit(el('credit'), file.credit)
    if (file.value === 'local') params.delete('data')
    else params.set('data', file.value) // for a reload with the other backend
    history.replaceState(null, '', `?${params}`)
  }
  return text
}

export function describe(name: string, image: MicroscopyImage): string {
  const count = (n: number, what: string) => (n > 1 ? `, ${n} ${what}` : '')
  const spacing = image.spacingUm
    ?.slice(0, image.dims[2] > 1 ? 3 : 2)
    .map((um) => Number(um.toPrecision(3)))
    .join(' x ')
  return (
    `${name}: ${image.dims.filter((n) => n > 1).join(' x ')}` +
    count(image.channels.length, 'channels') +
    count(image.timepoints, 'time points') +
    (spacing ? `, ${spacing} µm` : ', not calibrated')
  )
}

// --- Source and Series menus
const customOption = new Option()
const urlOption = new Option('Custom URL...', 'url')
source.append(urlOption, new Option('Your own file...', 'file'))
function listCustom(value: string, name: string) {
  customOption.value = value
  customOption.text = `${name} (custom)`
  urlOption.before(customOption)
}
const baseName = (url: string) => url.split(/[?#]/)[0].split('/').pop() || url

/** Open a sample by id, or any other value as a URL. */
function openUrl(value: string) {
  const data = DATASETS.find((d) => d.id === value)
  const url = data?.url ?? value
  const name = baseName(url)
  return run(name, async (signal) => {
    const images = await openMicroscopy(await download(url, signal))
    const { hidden = [], credit } = data ?? {}
    const text = await showImage(
      { value, name, images, hidden, credit },
      0,
      signal,
    )
    if (!data) listCustom(value, name)
    return text
  })
}
/** Opens one recording: `files` can hold the rest of a long OIR one too. */
function openFiles(files: File[]) {
  const names = new Set(files.map((f) => f.name))
  const goesOn = (f: File) =>
    names.has(`${f.name.replace(/\.oir$/i, '')}_00001`)
  const file = files.find(goesOn) ?? files[0]
  if (!file) return
  return run(file.name, async (signal) => {
    const images = await openMicroscopy(file, files)
    const opened = { value: 'local', name: file.name, images, hidden: [] }
    const text = await showImage(opened, 0, signal)
    localFiles = files
    listCustom('local', file.name)
    return text
  })
}
const urlDialog = el<HTMLDialogElement>('urlDialog')
const urlInput = el<HTMLInputElement>('url')
source.onchange = () => {
  const { value } = source
  if (value === 'file' || value === 'url') {
    source.value = shown?.value ?? ''
    if (value === 'file') return picker.click()
    urlDialog.returnValue = '' // Escape keeps the last one
    urlDialog.showModal()
    return
  }
  if (value === 'local') void openFiles(localFiles)
  else void openUrl(value)
}
urlDialog.onclose = () => {
  if (urlDialog.returnValue === 'open') void openUrl(urlInput.value)
}
el('urlCancel').onclick = () => urlDialog.close()
series.onchange = () => {
  const file = shown
  const index = Number(series.value)
  if (file) void run(file.name, (signal) => showImage(file, index, signal))
}
cancel.onclick = () => job.abort()
picker.onchange = () => {
  void openFiles([...(picker.files ?? [])])
  picker.value = ''
}
const main = document.querySelector('main') as HTMLElement
document.addEventListener('dragover', (e) => {
  e.preventDefault()
  main.classList.add('drop')
})
document.addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) main.classList.remove('drop') // left the window
})
document.addEventListener('drop', (e) => {
  e.preventDefault()
  main.classList.remove('drop')
  void openFiles([...(e.dataTransfer?.files ?? [])])
})

/** Lists `datasets` and opens the one `?data=` names, else the first. */
export function start(datasets: Dataset[], showOn: typeof show) {
  show = showOn
  const asked = params.get('data') || datasets[0].id
  // A link may name a sample that this page does not offer.
  const listed = DATASETS.filter((d) => datasets.includes(d) || d.id === asked)
  source.prepend(...listed.map((d) => new Option(d.label, d.id)))
  return openUrl(asked)
}

/** Calls `apply` with the menu's value, now and on each change. */
export function bind(id: string, apply: (value: string) => void) {
  const menu = el<HTMLSelectElement>(id)
  menu.onchange = () => apply(menu.value)
  apply(menu.value)
}
bind('theme', (v) => {
  document.documentElement.style.colorScheme = v
})
