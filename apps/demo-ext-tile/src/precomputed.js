import NiiVue, { SLICE_TYPE } from '@niivue/niivue'
import {
  openPrecomputed,
  precomputedChunkedSource,
} from '@niivue/nv-ext-tile/precomputed'

// Stream a Neuroglancer Precomputed image volume into NiiVue.
//
// The default is the MICrONS minnie65 EM layer of the MICrONS Explorer view
// this demo replicates (img65 there), opened at that view's position. Its
// finest scale is raw + gzip at 8 x 8 x 40 nm; every coarser scale is JPEG;
// all are sharded with the identity hash.
//
// Coordinates: a streamed level places voxel i at i * spacing (micrometres),
// so a point in the dataset's own nanometres maps to world micrometres as
// (nm - voxelOffset * resolution) / 1000 on the finest streamed scale.

const MINNIE65_EM =
  'precomputed://https://bossdb-open-data.s3.amazonaws.com/iarpa_microns/minnie/minnie65/em'
// The MICrONS Explorer link's position, [x, y, z] in its 4 x 4 x 40 nm display units.
const LINK_POSITION_NM = [174857.28125 * 4, 137594.859375 * 4, 21075.5 * 40]
const HALO = [3, 3, 3]
const params = new URLSearchParams(location.search)
const backend = params.get('backend') === 'webgl2' ? 'webgl2' : 'webgpu'
const RESIDENCY_BYTES =
  backend === 'webgpu' ? 4096 * 1024 * 1024 : 1280 * 1024 * 1024

const els = {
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

function startNm() {
  const given = params.get('nm')?.split(',').map(Number)
  return given?.length === 3 && given.every(Number.isFinite)
    ? given
    : LINK_POSITION_NM
}

// Dataset nanometres to the streamed volume's world micrometres.
function nmToWorld(nm, src) {
  const s = src.scales[0]
  return [0, 1, 2].map(
    (a) => (nm[a] - s.voxelOffset[a] * s.resolution[a]) / 1000,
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

async function load({ reopen }) {
  els.hud.textContent = 'Opening...'
  chunked?.dispose()
  chunked = null
  await nv.removeAllVolumes()
  if (reopen || !volume) {
    volume = await openPrecomputed(els.url.value)
    fillFinest(volume.info)
  }
  // One source per load: the finest scale picked and every coarser one.
  source?.dispose()
  const finest = Number(els.finest.value)
  source = precomputedChunkedSource(volume, {
    scales: volume.info.scales.map((_, i) => i).filter((i) => i >= finest),
  })
  chunked = await nv.loadChunkedVolume(source, {
    name: els.url.value.split('/').slice(-2).join('/'),
    calMin: Number(els.calMin.value),
    calMax: Number(els.calMax.value),
    colormap: 'gray',
    budgetBytes: RESIDENCY_BYTES,
    halo: HALO,
  })
  nv.setCrosshairPos(nmToWorld(startNm(), source))
}

function hud() {
  if (!nv || !source) return
  const stream = nv.chunkStreamStats?.()
  const cache = source.chunkCache.stats
  const lines = [
    `levels   ${source.levels.length} (finest ${source.scales[0].key}, ${source.levels[0].shape.join(' x ')})`,
    `chunks   ${cache.entries} decoded, ${(cache.bytes / 2 ** 20).toFixed(0)} MiB, ${cache.evicted} evicted`,
  ]
  if (stream)
    lines.push(
      `bricks   ${stream.resident} resident, ${stream.pending} pending, ${stream.inFlight} in flight of ${stream.total}`,
    )
  const [x, y, z] = nv.getCrosshairPos()
  const s = source.scales[0]
  const nm = [x, y, z].map(
    (v, a) => v * 1000 + s.voxelOffset[a] * s.resolution[a],
  )
  lines.push(
    `position ${nm.map((v, a) => (v / [4, 4, 40][a]).toFixed(0)).join(', ')} (Neuroglancer 4 x 4 x 40 nm units)`,
  )
  els.hud.textContent = lines.join('\n')
}

async function main() {
  els.url.value = params.get('url') ?? MINNIE65_EM
  els.backend.value = backend
  nv = new NiiVue({
    backend,
    backgroundColor: [0, 0, 0, 1],
    sliceType: SLICE_TYPE.AXIAL,
    maxTextureDimension3D: 256,
    maxChunkResidencyBytes: RESIDENCY_BYTES,
  })
  await nv.attachToCanvas(els.canvas)
  els.load.onclick = () => load({ reopen: true }).catch(fail)
  els.finest.onchange = () => load({ reopen: false }).catch(fail)
  const applyWindow = () => {
    const vol = nv.volumes[0]
    if (!vol) return
    vol.calMin = Number(els.calMin.value)
    vol.calMax = Number(els.calMax.value)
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
