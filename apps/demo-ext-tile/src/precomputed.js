import NiiVue, { DRAG_MODE, SLICE_TYPE } from '@niivue/niivue'
import {
  openPrecomputed,
  precomputedChunkedSource,
} from '@niivue/nv-ext-tile/precomputed'

// Stream a Neuroglancer Precomputed image volume into NiiVue.
//
// BigBrain (EBRAINS) is raw and unsharded, 20 um at its finest. FAFB (Google)
// is JPEG and unsharded, 4 x 4 x 40 nm. The MICrONS minnie65 EM is the img65
// layer of the MICrONS Explorer view this work replicates: raw + gzip at
// 8 x 8 x 40 nm, JPEG above, every scale sharded with the identity hash. The
// two EM pyramids stop above core's coarse floor caps, so the source adds
// synthetic 2x levels for them (floorFactors in the HUD).
//
// Coordinates: a streamed level places voxel i at i * spacing (micrometres),
// so a point in the dataset's own nanometres maps to world micrometres as
// (nm - voxelOffset * resolution) / 1000 on the finest streamed scale.

// nm: start point in dataset nanometres (null: the volume's centre).
// window: [calMin, calMax], or null to let core place it from the data.
const DATASETS = {
  bigbrain: {
    label: 'BigBrain 20 um (EBRAINS)',
    url: 'precomputed://https://neuroglancer.humanbrainproject.eu/precomputed/BigBrainRelease.2015/8bit',
    nm: null,
    window: null,
  },
  fafb: {
    label: 'FAFB v14 fly brain EM (Google)',
    url: 'precomputed://gs://neuroglancer-fafb-data/fafb_v14/fafb_v14_orig',
    nm: null,
    window: null,
  },
  minnie65: {
    label: 'MICrONS minnie65 EM (BossDB)',
    url: 'precomputed://https://bossdb-open-data.s3.amazonaws.com/iarpa_microns/minnie/minnie65/em',
    // The MICrONS Explorer link's position, from its 4 x 4 x 40 nm display units.
    nm: [174857.28125 * 4, 137594.859375 * 4, 21075.5 * 40],
    window: [86, 172],
  },
  h01: {
    label: 'H01 human cortex EM (Google, 4 x 10^15 voxels)',
    url: 'precomputed://gs://h01-release/data/20210601/4nm_raw',
    nm: null,
    window: null,
  },
  carina: {
    label: 'Carina Nebula, Roman (45680 x 28406 RGB)',
    // Built by iiif-volumetric-server's to-precomputed; that server also serves a local copy at /precomputed/carina.
    url: 'https://niivue.github.io/niivue-demo-images/precomputed/carina',
    nm: null,
    window: null,
  },
}
const HALO = [3, 3, 3]
const params = new URLSearchParams(location.search)
const backend = params.get('backend') === 'webgl2' ? 'webgl2' : 'webgpu'
const RESIDENCY_BYTES =
  backend === 'webgpu' ? 4096 * 1024 * 1024 : 1280 * 1024 * 1024

const els = {
  dataset: document.getElementById('dataset'),
  url: document.getElementById('url'),
  load: document.getElementById('load'),
  finest: document.getElementById('finest'),
  calMin: document.getElementById('calMin'),
  calMax: document.getElementById('calMax'),
  view: document.getElementById('view'),
  backend: document.getElementById('backend'),
  hud: document.getElementById('hud'),
  canvas: document.getElementById('gl'),
}

let nv
let volume
let source
let chunked

// Dataset nanometres to start at, or null for the volume's centre.
function startNm() {
  const given = params.get('nm')?.split(',').map(Number)
  if (given?.length === 3 && given.every(Number.isFinite)) return given
  return DATASETS[els.dataset.value]?.nm ?? null
}

function pickDataset(key) {
  const d = DATASETS[key]
  if (!d) return
  els.dataset.value = key
  els.url.value = d.url
  els.calMin.value = d.window ? String(d.window[0]) : ''
  els.calMax.value = d.window ? String(d.window[1]) : ''
}

// An empty window input lets core place the window from the coarse floor.
const windowValue = (input) =>
  input.value.trim() === '' ? undefined : Number(input.value)

// Local voxel (fractional) to NiiVue voxel: the source reverses y and z.
const turn = (v, a, s) => (a === 0 ? v : s.size[a] - 1 - v)

// Dataset nanometres to the streamed volume's world micrometres.
function nmToWorld(nm, src) {
  const s = src.scales[0]
  return [0, 1, 2].map(
    (a) =>
      (turn(nm[a] / s.resolution[a] - s.voxelOffset[a], a, s) *
        s.resolution[a]) /
      1000,
  )
}

function fillFinest(info) {
  const keep = els.finest.value
  els.finest.replaceChildren(
    ...info.scales.map((s, i) => {
      const o = document.createElement('option')
      o.value = String(i)
      o.textContent = `${s.key} (${s.encoding}${s.sharding ? ', sharded' : ''})`
      return o
    }),
  )
  els.finest.value = keep && Number(keep) < info.scales.length ? keep : '0'
}

// Each load bumps the generation; one overtaken by a newer pick drops out.
let loadGen = 0
// Scene clears run in pick order, so an older clear cannot land after a newer
// load has added its volume.
let clearing = Promise.resolve()

async function load({ reopen }) {
  const gen = ++loadGen
  const current = () => gen === loadGen
  const url = els.url.value
  els.hud.textContent = 'Opening...'
  chunked?.dispose()
  chunked = null
  const cleared = clearing.then(() => nv.removeAllVolumes())
  clearing = cleared.catch(() => {})
  await cleared
  if (reopen || !volume) {
    const opened = await openPrecomputed(url)
    if (!current()) return
    volume = opened
    fillFinest(volume.info)
  }
  // One source per load: the finest scale picked and every coarser one.
  source?.dispose()
  const finest = Number(els.finest.value)
  const { dataType, numChannels } = volume.info
  source = precomputedChunkedSource(volume, {
    // Three uint8 channels (a colour JPEG pyramid) stream as RGB.
    rgb: dataType === 'uint8' && numChannels === 3,
    scales: volume.info.scales.map((_, i) => i).filter((i) => i >= finest),
  })
  const calMin = windowValue(els.calMin)
  const calMax = windowValue(els.calMax)
  let loaded
  try {
    loaded = await nv.loadChunkedVolume(source, {
      name: url.split('/').slice(-2).join('/'),
      ...(calMin === undefined ? {} : { calMin }),
      ...(calMax === undefined ? {} : { calMax }),
      colormap: 'gray',
      budgetBytes: RESIDENCY_BYTES,
      halo: HALO,
      ...(source.levels[0].shape[2] === 1 ? flatBricks() : {}),
      ...(params.get('radius') ? { radius: Number(params.get('radius')) } : {}),
    })
  } catch (err) {
    if (current()) throw err
    return
  }
  if (!current()) {
    // A newer pick cleared the scene before this volume was added.
    loaded.dispose()
    const index = nv.volumes.indexOf(loaded.volume)
    if (index >= 0) await nv.removeVolume(index)
    return
  }
  chunked = loaded
  const nm = startNm()
  if (nm) nv.setCrosshairPos(nmToWorld(nm, source))
}

// A one-slice-deep image streams 512-pixel tiles, not the 128-voxel cubes a
// volume uses: a 512 x 512 x 1 brick is 1 MiB at 4 B/voxel. Its texture limit
// is the device's, not the 256 the NiiVue option above forces for volumes.
function flatBricks() {
  const gl = document.createElement('canvas').getContext('webgl2')
  const max3D =
    backend === 'webgpu'
      ? 2048
      : (gl?.getParameter(gl.MAX_3D_TEXTURE_SIZE) ?? 256)
  gl?.getExtension('WEBGL_lose_context')?.loseContext()
  return { cellEdge: 512, deviceLimit: max3D }
}

function hud() {
  if (!nv || !source) return
  const stream = nv.chunkStreamStats?.()
  const cache = source.chunkCache.stats
  const lines = [
    `levels   ${source.levels.length} (finest ${source.scales[0].key}, ${source.levels[0].shape.join(' x ')}; floorFactors ${source.floorFactors.join(', ') || 'none'})`,
    `chunks   ${cache.entries} decoded, ${(cache.bytes / 2 ** 20).toFixed(0)} MiB, ${cache.evicted} evicted`,
  ]
  if (stream)
    lines.push(
      `bricks   ${stream.resident} resident, ${stream.pending} pending, ${stream.inFlight} in flight of ${stream.total}`,
    )
  const [x, y, z] = nv.getCrosshairPos()
  const s = source.scales[0]
  const nm = [x, y, z].map(
    (v, a) =>
      (turn((v * 1000) / s.resolution[a], a, s) + s.voxelOffset[a]) *
      s.resolution[a],
  )
  lines.push(`position ${nm.map((v) => v.toFixed(0)).join(', ')} nm`)
  els.hud.textContent = lines.join('\n')
}

async function main() {
  els.dataset.replaceChildren(
    ...Object.entries(DATASETS).map(([key, d]) => {
      const o = document.createElement('option')
      o.value = key
      o.textContent = d.label
      return o
    }),
  )
  pickDataset(
    DATASETS[params.get('dataset')] ? params.get('dataset') : 'bigbrain',
  )
  if (params.get('url')) els.url.value = params.get('url')
  els.dataset.onchange = () => {
    pickDataset(els.dataset.value)
    load({ reopen: true }).catch(fail)
  }
  els.backend.value = backend
  nv = new NiiVue({
    backend,
    backgroundColor: [0, 0, 0, 1],
    sliceType: SLICE_TYPE.AXIAL,
    secondaryDragMode: DRAG_MODE.pan,
    maxTextureDimension3D: 256,
    maxChunkResidencyBytes: RESIDENCY_BYTES,
  })
  await nv.attachToCanvas(els.canvas)
  els.load.onclick = () => load({ reopen: true }).catch(fail)
  els.finest.onchange = () => load({ reopen: false }).catch(fail)
  const applyWindow = () => {
    const vol = nv.volumes[0]
    const calMin = windowValue(els.calMin)
    const calMax = windowValue(els.calMax)
    if (!vol || calMin === undefined || calMax === undefined) return
    vol.calMin = calMin
    vol.calMax = calMax
    nv.updateGLVolume()
  }
  els.calMin.onchange = applyWindow
  els.calMax.onchange = applyWindow
  els.view.onchange = () => {
    nv.sliceType = Number(els.view.value)
  }
  els.backend.onchange = () => {
    params.set('backend', els.backend.value)
    location.search = params.toString()
  }
  setInterval(hud, 500)
  await load({ reopen: true })
}

function fail(err) {
  console.error(err)
  els.hud.textContent = `Error: ${err?.message ?? err}`
}

main().catch(fail)
