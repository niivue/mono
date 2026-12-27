import NiiVue, {
  CHANNEL_COLORMAPS,
  CHANNEL_GRAY_COLORMAP,
  channelColormapsFor,
  DRAG_MODE,
  getBitsPerVoxel,
  OVERLAY_COLOR_BLEND,
} from '@niivue/niivue'
import { loadMicroscopyVolumes, openPlate } from '@niivue/nv-ext-microscopy'
import { droppedFiles } from './drop'

// A plate holds hundreds of wells, each imaged at several places (fields).
// `openPlate` lists them from the plate's index; only the field picked here is
// read, one volume per channel. Fields are not stitched. OME-Zarr plates have
// their own reader, which returns the same shape.

const GALLERY = 'https://cellpainting-gallery.s3.amazonaws.com/'
const JUMP = 'JUMP Cell Painting, Cell Painting Gallery (CC0)'
const IMAGEXPRESS =
  'https://data.niivue.com/microscopy/imagexpress/OASIS-3RsC--CP-Device57'
/**
 * The sample's folder, each file read when asked for: an ImageXpress index
 * names no files, so `openPlate` takes it only with them.
 */
function imageXpressFiles() {
  const root = IMAGEXPRESS.slice(0, IMAGEXPRESS.lastIndexOf('/') + 1)
  const name = IMAGEXPRESS.slice(root.length)
  const paths = [`${name}.HTD`]
  for (const place of ['A02', 'A03', 'A04', 'B01', 'B02', 'B03'])
    for (let site = 1; site <= 3; site++)
      for (let wave = 1; wave <= 5; wave++)
        paths.push(`TimePoint_1/${name}_${place}_s${site}_w${wave}.TIF`)
  const read = async (path) => {
    // Reads while the plate opens are not a field's, so no field cancels them.
    const signal = plateSource === files ? reading.signal : undefined
    const response = await fetch(root + path, { signal })
    if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`)
    return response
  }
  const files = paths.map((path) =>
    Object.defineProperties(new File([], path.split('/').pop()), {
      webkitRelativePath: { value: path },
      text: { value: async () => (await read(path)).text() },
      arrayBuffer: { value: async () => (await read(path)).arrayBuffer() },
    }),
  )
  return files
}
const SAMPLES = [
  {
    label: 'Yokogawa CV8000, 384 wells (index 6 MB)',
    url: `${GALLERY}cpg0016-jump/source_2/images/20210607_Batch_2/images/1053601756/MeasurementData.mlf`,
    credit: JUMP,
  },
  {
    label: 'Opera Phenix, 384 wells (index 48 MB)',
    url: `${GALLERY}cpg0000-jump-pilot/source_4/images/2020_11_04_CPJUMP1/images/BR00116991__2020-11-05T19_51_35-Measurement1/Images/Index.idx.xml`,
    credit: JUMP,
  },
  {
    label: 'Opera Phenix, Harmony 7, 16 fields of one well (4 MB a field)',
    url: 'https://data.niivue.com/microscopy/harmony7/Images/Index.xml',
    credit:
      'Sophia Mädler, Niklas Schmacke, scPortrait (CC BY 4.0), doi.org/10.5281/zenodo.14193689',
  },
  {
    label: 'ImageXpress, 6 wells (42 MB a field)',
    url: `${IMAGEXPRESS}.HTD`,
    credit: 'OASIS, Cell Painting Gallery (CC0), slice 20 of 41',
    files: imageXpressFiles,
  },
]
/** Channels ticked at first: as many as fit. */
const BUDGET = 512 * 2 ** 20
/** An OME-Zarr channel past this is read only once it is ticked. */
const ASK_BYTES = 256 * 2 ** 20

const el = (id) => document.getElementById(id)
const plateSelect = el('plate')
const imageSelect = el('image')
const query = new URLSearchParams(location.search)
const isWebKit =
  /AppleWebKit/.test(navigator.userAgent) &&
  !/Chrome|Chromium|Edg\//.test(navigator.userAgent)

const nv1 = new NiiVue({
  backend: query.get('backend') === 'webgl2' ? 'webgl2' : 'webgpu',
  isAntiAlias: !isWebKit, // slow there (#381)
  backgroundColor: [0, 0, 0, 1],
  sliceType: 0,
  isColorbarVisible: false,
  isOrientationTextVisible: false,
  isOrientCubeVisible: false,
  crosshairWidth: 0, // a field is one picture
  secondaryDragMode: DRAG_MODE.pan,
  isYoked3DTo2DZoom: true,
  isDragDropEnabled: false,
})
nv1.volumeIsChannelStack = true
nv1.volumeOverlayColorBlend = OVERLAY_COLOR_BLEND.MAX
window.nv1 = nv1

let isShowingLocation = false
// textContent: file and channel names come from the data.
function say(message) {
  isShowingLocation = false
  el('status').textContent = message
}
el('gl1').addEventListener('pointerdown', () => {
  isShowingLocation = true
})
nv1.addEventListener('locationChange', (e) => {
  if (isShowingLocation) el('status').textContent = e.detail.string
})
await nv1.attachTo('gl1')
el('webgpuCheck').checked = nv1.backend === 'webgpu'
el('webgpuCheck').onchange = (e) =>
  nv1.reinitializeView({ backend: e.target.checked ? 'webgpu' : 'webgl2' })
el('view').onchange = (e) => {
  nv1.sliceType = Number(e.target.value)
}

let plate = null
/** What `plate` was opened from. */
let plateSource = null
let well = null
let field = null
let credit = ''
let reading = new AbortController()

/** What the fields of a well come to. */
function wellStatus({ fields }) {
  const has = (status) => fields.some((f) => f.status === status)
  return has('available')
    ? 'available'
    : has('unverified')
      ? 'unverified'
      : 'unavailable'
}

const STATUS_TEXT = {
  available: 'available',
  unverified: 'listed, not fully read',
  unavailable: 'unavailable',
}
function paint(cell, status, isSelected, title) {
  cell.className = `cell ${status}`
  cell.setAttribute('aria-pressed', String(isSelected))
  cell.title = `${title}: ${STATUS_TEXT[status]}`
  cell.setAttribute('aria-label', cell.title)
}

const cells = new Map() // well or field -> its button
function cellFor(item, onclick) {
  const cell = document.createElement('button')
  cell.type = 'button'
  cell.onclick = onclick
  cells.set(item, cell)
  return cell
}

function refresh() {
  for (const w of plate.wells) {
    // One tab stop for the map; arrow keys move within it.
    cells.get(w).tabIndex = w === well ? 0 : -1
    paint(
      cells.get(w),
      wellStatus(w),
      w === well,
      `${w.name}, ${w.fields.length} fields`,
    )
  }
  for (const f of well.fields)
    paint(cells.get(f), f.status, f === field, `${well.name}, field ${f.name}`)
}

const ARROWS = {
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
}
el('wells').onkeydown = (e) => {
  const from = plate?.wells.find((w) => cells.get(w) === e.target)
  const [down, right] = ARROWS[e.key] ?? []
  if (!from || down === undefined) return
  e.preventDefault()
  // The nearest imaged well that way in the row or column.
  const steps = (w) =>
    (w.row - from.row) * down + (w.column - from.column) * right
  const [to] = plate.wells
    .filter((w) => (down ? w.column === from.column : w.row === from.row))
    .filter((w) => steps(w) > 0)
    .sort((a, b) => steps(a) - steps(b))
  cells.get(to)?.focus()
}

function showPlate() {
  el('plateName').textContent =
    `${plate.name}: ${plate.rows} x ${plate.columns} wells`
  const grid = el('wells')
  grid.style.gridTemplateColumns = `1.1rem repeat(${plate.columns}, minmax(0, 1fr))`
  cells.clear()
  const heading = (text, row, column) => {
    const span = document.createElement('span')
    span.textContent = text
    span.style.gridArea = `${row} / ${column}`
    return span
  }
  const items = []
  for (let c = 1; c <= plate.columns; c++)
    items.push(heading(plate.columnNames?.[c - 1] ?? c, 1, c + 1))
  for (let r = 0; r < plate.rows; r++) {
    const letter =
      plate.rowNames?.[r] ??
      (r > 25 ? 'A' : '') + String.fromCharCode(65 + (r % 26))
    items.push(heading(letter, r + 2, 1))
  }
  for (const w of plate.wells) {
    const cell = cellFor(w, () => pickWell(w))
    cell.style.gridArea = `${w.row + 2} / ${w.column + 2}`
    items.push(cell)
  }
  grid.replaceChildren(...items)
  const [first = '', ...rest] = plate.problems ?? []
  el('problems').textContent =
    first + (rest.length ? ` (and ${rest.length} more)` : '')
  el('problems').title = plate.problems?.join('\n') ?? ''
}

/** The fields where the stage put them, or a numbered list without positions. */
function showFields() {
  el('wellName').textContent = `Well ${well.name}: ${well.fields.length} fields`
  const box = el('fields')
  const places = new Set(well.fields.map((f) => f.position?.join()))
  const isPlaced = !places.has(undefined) && places.size === well.fields.length
  box.className = isPlaced ? 'placed' : ''
  const axis = (i) => {
    const at = [...new Set(well.fields.map((f) => f.position?.[i]))].sort(
      (a, b) => a - b,
    )
    // A field is about as wide as the smallest step between two in a row.
    return { low: at[0], span: at[at.length - 1] - at[0] }
  }
  let size = Infinity
  if (isPlaced)
    for (const [i, { position: a }] of well.fields.entries())
      for (const { position: b } of well.fields.slice(i + 1))
        size = Math.min(
          size,
          Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])),
        )
  if (size === Infinity) size = 1
  const [x, y] = isPlaced ? [axis(0), axis(1)] : []
  const rem = (length) => (length / (Math.max(x.span, y.span) + size)) * 11
  // Numbers too wide for the map stay in the titles.
  const digits = Math.max(...well.fields.map((f) => f.name.length))
  const isNumbered = !isPlaced || rem(size) > 0.4 + 0.45 * digits
  box.replaceChildren(
    ...well.fields.map((f) => {
      const cell = cellFor(f, () => pickField(f))
      if (isNumbered) cell.textContent = f.name
      if (isPlaced) {
        cell.style.left = `${rem(f.position[0] - x.low)}rem`
        cell.style.top = `${rem(y.low + y.span - f.position[1])}rem`
        cell.style.width = cell.style.height = `calc(${rem(size)}rem - 3px)`
      }
      return cell
    }),
  )
}

const firstReadable = (fields) =>
  fields.find((f) => f.status !== 'unavailable') ?? fields[0]

async function pickWell(next) {
  const wanted = field?.name
  for (const f of well?.fields ?? []) cells.delete(f)
  well = next
  field = null
  showFields()
  const same = well.fields.find((f) => f.name === wanted)
  await pickField(
    same && same.status !== 'unavailable' ? same : firstReadable(well.fields),
  )
}

const plural = (n, noun) => `${n} ${noun}${n === 1 ? '' : 's'}`
const describe = ({ name, channels, dims, timepoints }) =>
  `${name}: ${plural(channels.length, 'channel')}, ${plural(dims[2], 'slice')}` +
  (timepoints > 1 ? `, ${timepoints} time points` : '')

/** What the image and channel controls were built for. */
let offered = ''

async function pickField(next) {
  field = next
  refresh()
  let failure = ''
  if (field.open) {
    // An OME-Zarr field: its channels and size are in its own metadata.
    reading.abort()
    el('controls').disabled = true // still the last field's
    say(`Reading ${well.name}, field ${field.name}...`)
    try {
      await next.open()
    } catch (error) {
      if (field !== next) return
      console.error(error)
      failure = `${well.name}, field ${field.name}: ${error.message}. Click it to try again.`
    }
    if (field !== next) return
    refresh()
  }
  if (!field.images.length) {
    reading.abort()
    offered = ''
    imageSelect.replaceChildren()
    el('imageRow').hidden = el('timeRow').hidden = true
    el('channels').replaceChildren()
    if (failure) say(failure)
    else sayProblem()
    await nv1.loadVolumes([])
    return
  }
  el('controls').disabled = false
  // Mostly the next field has the same images and channels: keep the choice.
  const offer = JSON.stringify(
    field.images.map((i) => [describe(i), i.dims, i.channels]),
  )
  if (offer !== offered || mustAsk(shownImage())) {
    offered = offer
    imageSelect.replaceChildren(
      ...field.images.map((image, i) => new Option(describe(image), i)),
    )
    el('imageRow').hidden = field.images.length < 2
    showChannels()
  }
  await load()
}
imageSelect.onchange = () => {
  showChannels()
  load()
}

function sayProblem() {
  const [first, ...rest] = field.problems
  say(
    `${well.name}, field ${field.name} is unavailable: ${first}` +
      (rest.length ? ` (and ${rest.length} more)` : ''),
  )
}

const RGB = new Map(
  [...CHANNEL_COLORMAPS, CHANNEL_GRAY_COLORMAP].map((c) => [c.name, c.rgb]),
)
const shownImage = () => field.images[Number(imageSelect.value)]
const isBrightfield = ({ color }) => color?.every((v) => v === 255) ?? false
/** Decided over all channels, so ticking one recolors no other. */
function colormapsOf({ channels }) {
  const hues = channelColormapsFor(
    channels.filter((c) => !isBrightfield(c)).map((c) => c.color),
  )
  return channels.map((c) =>
    isBrightfield(c) ? CHANNEL_GRAY_COLORMAP.name : hues.shift(),
  )
}

const channelBytes = ({ dims, channels }) =>
  (dims.reduce((a, b) => a * b) * getBitsPerVoxel(channels[0].datatypeCode)) / 8
/** Its store has no level small enough to read unasked. */
const mustAsk = (image) => field.open && channelBytes(image) > ASK_BYTES

function showChannels() {
  const image = shownImage()
  const colormaps = colormapsOf(image)
  // Bright all over, a brightfield channel would hide the fluorescence.
  const isMixed = !image.channels.every(isBrightfield)
  let left = mustAsk(image)
    ? 0
    : Math.max(1, Math.floor(BUDGET / channelBytes(image)))
  el('channels').replaceChildren(
    ...image.channels.map((channel, c) => {
      const label = document.createElement('label')
      const box = Object.assign(document.createElement('input'), {
        type: 'checkbox',
        value: String(c),
        checked: !(isMixed && isBrightfield(channel)) && left-- > 0,
      })
      box.onchange = () => load()
      const swatch = document.createElement('span')
      swatch.className = 'swatch'
      swatch.style.background = `rgb(${RGB.get(colormaps[c])?.join(',')})`
      label.append(box, swatch, channel.name)
      return label
    }),
  )
  el('timeRow').hidden = image.timepoints < 2
  el('time').max = String(image.timepoints - 1)
  el('time').value = '0'
}

el('time').onchange = async () => {
  const { signal } = reading
  const [volume] = nv1.volumes
  if (!volume) return load() // the last time point could not be read
  const wanted = Number(el('time').value)
  let problem = ''
  try {
    await nv1.setFrame4D(volume.id, wanted)
  } catch (error) {
    problem = `Time point ${wanted}: ${error.message}`
  }
  // Another field, even one still loading, or a later time point took over.
  if (signal.aborted || Number(el('time').value) !== wanted) return
  el('time').value = String(nv1.getFrame4D(volume.id))
  say(problem || summary)
  refresh()
}
/** The status line of the image on screen. */
let summary = ''

/** Read the ticked channels of the field; the latest call wins. */
async function load() {
  reading.abort()
  reading = new AbortController()
  const { signal } = reading
  const image = shownImage()
  const channels = [...el('channels').querySelectorAll('input:checked')].map(
    (box) => Number(box.value),
  )
  const title = `${well.name}, field ${field.name}`
  // The slider moves the volumes on screen: none, until these are.
  el('time').disabled = true
  if (!channels.length) {
    await nv1.loadVolumes([])
    return say(
      mustAsk(image)
        ? `${title}: ${Math.round(channelBytes(image) / 2 ** 20)} MiB a channel, so none is read yet. Tick one to read it.`
        : `${title}: no channel ticked`,
    )
  }
  say(`Reading ${title}...`)
  const colormaps = colormapsOf(image)
  try {
    const volumes = await loadMicroscopyVolumes([image], {
      channels,
      timepoint: Number(el('time').value),
      signal,
    })
    if (signal.aborted) return
    await nv1.loadVolumes(
      volumes.map((v, i) => ({ ...v, colormap: colormaps[channels[i]] })),
    )
    if (signal.aborted) return
    // Mostly background: over the full range the cells would stay dark.
    for (const [i, v] of nv1.volumes.entries())
      nv1.setVolume(i, {
        calMin: v.robustMin ?? v.globalMin,
        calMax: v.robustMax ?? v.globalMax,
      })
    el('time').disabled = false
    const [x, y, z] = image.dims
    const um = image.spacingUm?.[0]
    summary =
      `${title}: ${x} x ${y}${z > 1 ? ` x ${z}` : ''}, ` +
      `${um ? `${um.toFixed(3)} µm a pixel` : 'not calibrated'}, ${field.open ? image.name.toLowerCase() : 'as recorded'}` +
      `${credit && `. ${credit}`}`
    say(summary)
  } catch (error) {
    if (signal.aborted) return
    // Not the last field's picture under this one's name.
    await nv1.loadVolumes([])
    if (signal.aborted) return
    if (field.status === 'unavailable') sayProblem()
    else say(`${title}: ${error.message}. Click it to try again.`)
    el('time').disabled = false
    console.error(error)
  }
  refresh()
}

const VENDOR_INDEX = /\.(xml|mlf|htd)$/i
/** A vendor's folder can hold a Zarr made from it, and a Zarr other XML. */
const VENDOR_FILE = /^(index(\.idx)?\.xml|measurementdata\.mlf|.*\.htd)$/i
/** A plate from its URL or files, by the reader their names call for. */
async function readPlate(source, signal) {
  const isUrl = typeof source === 'string'
  const isZip =
    !isUrl && source.length === 1 && /\.(zip|ozx)$/i.test(source[0].name)
  const isZarr = isUrl
    ? !VENDOR_INDEX.test(new URL(source, location.href).pathname)
    : isZip ||
      (source.some((f) => /^(zarr\.json|\.zattrs)$/.test(f.name)) &&
        !source.some((f) => VENDOR_FILE.test(f.name)))
  if (!isZarr) return openPlate(source)
  const { openOmeZarrPlate } = await import('@niivue/nv-ext-tile/zarr')
  return openOmeZarrPlate(isZip ? source[0] : source, { signal })
}

let opening = 0
let openAbort = new AbortController()
async function open(source, label, nextCredit = '') {
  const mine = ++opening
  openAbort.abort()
  openAbort = new AbortController()
  say(`Opening ${label}...`)
  try {
    const next = await readPlate(source, openAbort.signal)
    if (mine !== opening) return false
    plate = next
    plateSource = source
    credit = nextCredit
    well = field = null
    offered = ''
    showPlate()
    const start =
      plate.wells.find((w) => wellStatus(w) !== 'unavailable') ?? plate.wells[0]
    await pickWell(start)
    return mine === opening
  } catch (error) {
    if (mine !== opening) return false // replaced, so aborted
    say(`Could not open ${label}: ${error.message}`)
    console.error(error)
    return false
  }
}

// Names a plate that is not a sample; the map's heading says which.
const LOCAL = 'local'
let shown = LOCAL
const CUSTOM = 'custom'
async function openUrl(url) {
  const sample = SAMPLES.find((s) => s.url === url)
  const source = sample?.files?.() ?? url
  if (await open(source, sample?.label ?? url, sample?.credit))
    shown = sample ? url : LOCAL
  plateSelect.value = shown
}
for (const { label, url } of SAMPLES) plateSelect.append(new Option(label, url))
plateSelect.append(new Option('Plate URL...', CUSTOM))
const localOption = new Option('Your own plate', LOCAL)
localOption.hidden = true
plateSelect.append(localOption)
plateSelect.onchange = async () => {
  let url = plateSelect.value
  if (url === CUSTOM) {
    plateSelect.value = shown
    url = window
      .prompt(
        'URL of a MeasurementData.mlf, Index.idx.xml, Harmony Index.xml or OME-Zarr plate (the host must send CORS)',
      )
      ?.trim()
    if (!url) return
  }
  await openUrl(url)
}

async function openFiles(files) {
  if (!files.length) return
  if (await open(files, 'the folder')) shown = plateSelect.value = LOCAL
}
el('folderBtn').onclick = () => el('folder').click()
el('folder').onchange = async (e) => {
  const files = [...e.target.files]
  e.target.value = '' // so the same folder can be picked again
  await openFiles(files)
}
document.addEventListener('dragover', (e) => {
  e.preventDefault()
  document.body.classList.add('dropping')
})
document.addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) document.body.classList.remove('dropping')
})
document.addEventListener('drop', async (e) => {
  e.preventDefault()
  document.body.classList.remove('dropping')
  await openFiles(await droppedFiles(e.dataTransfer))
})

await openUrl(query.get('url') ?? SAMPLES[0].url)
