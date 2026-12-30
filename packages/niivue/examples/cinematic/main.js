import NiiVue, {
  buildCinematicDefaultPreset,
  buildCinematicExtractedT1Preset,
  CINEMATIC_CT_PRESETS,
  SLICE_TYPE,
  VOLUME_RENDER_MODE,
} from '../../src/index.ts'
import angio from './cr_angio.json'
import angio1d from './cr_angio_1d.json'
import t1 from './cr_t1.json'
import t1Mod from './cr_t1_mod.json'
import siamT1 from './siam_t1.json'
import tsAbdoPelvis from './ts_abdopelvis.json'
import tsWholeBody from './ts_wholebody.json'

const aaCheck = document.getElementById('aaCheck')
const clipColorSelect = document.getElementById('clipColorSelect')
const clipSelect = document.getElementById('clipSelect')
const colorBtn = document.getElementById('colorBtn')
const controls = document.getElementById('controls')
const cutawayCheck = document.getElementById('cutawayCheck')
const fastRenderingCheck = document.getElementById('fastRenderingCheck')
const gl1 = document.getElementById('gl1')
const labelSelect = document.getElementById('labelSelect')
const modeSelect = document.getElementById('modeSelect')
const modeText = document.getElementById('modeText')
const renderPanel = document.getElementById('renderPanel')
const saveBtn = document.getElementById('saveBtn')
const tfSelect = document.getElementById('tfSelect')
const timeText = document.getElementById('timeText')
const volumeSelect = document.getElementById('volumeSelect')
const webgpuCheck = document.getElementById('webgpuCheck')

// Transfer functions: NiiVue colormaps with the optional cinematic keys
// (E, S, gradient, gMax, shininess, labelBlend; see ColorMap).
const PRESETS = {
  ...CINEMATIC_CT_PRESETS,
  cr_angio: angio,
  cr_angio_1d: angio1d,
  cr_t1: t1,
  cr_t1_mod: t1Mod,
}

// Presets fitted to each volume's own intensities, rebuilt on every apply.
const VOLUME_PRESETS = {
  cr_default: buildCinematicDefaultPreset,
  cr_t1_extracted: buildCinematicExtractedT1Preset,
}
const isPreset = (name) => name in PRESETS || name in VOLUME_PRESETS

// ?sample=<id> picks a sample; ?url=... adds a volume; ?tf=... picks a preset;
// ?mode=classic|cinematic; ?clip=0..6 picks a clip preset, ?cutaway=1,
// ?clipcolor=transparent|translucent|shading;
// ?backend=webgl2|webgpu; ?azimuth=, ?elevation=; ?<setting>= sets a slider.
const params = new URLSearchParams(location.search)
// Calibrated (int16 Hounsfield) CT samples, each with a suggested preset.
// CT_AVM and CT_pitch in the same repository are uint8, so HU presets do not apply.
const DEMO_BASE = 'https://data.niivue.com/'
// labels: a label image on the same grid, with a material table (label
// colormap plus per-label S, lo/hi intensity ramp, surface, normalize).
const SAMPLES = [
  {
    id: 'ct-abdo',
    name: 'CT_Abdo (cardiac CTA)',
    url: `${DEMO_BASE}CT_Abdo.nii.gz`,
    tf: 'cr_angio',
  },
  {
    id: 'ct-philips',
    name: 'CT_Philips (head)',
    url: `${DEMO_BASE}CT_Philips.nii.gz`,
    tf: 'cr_bone',
  },
  {
    id: 'ct-electrodes',
    name: 'CT_Electrodes (head)',
    url: `${DEMO_BASE}CT_Electrodes.nii.gz`,
    tf: 'cr_skin_bone',
  },
  {
    id: 'ct-wholebody',
    name: 'CT_WholeBody (1.5 mm, 59 MB)',
    url: `${DEMO_BASE}CT_WholeBody.nii.gz`,
    tf: 'cr_skin_bone',
  },
  {
    id: 'ct-wholebody-labels',
    name: 'CT_WholeBody + TotalSegmentator labels',
    url: `${DEMO_BASE}CT_WholeBody.nii.gz`,
    tf: 'cr_ct_mod',
    labels: {
      // ?v= versions the URL: bump it when the file changes (the query is
      // part of Cloudflare's cache key, so it skips the 1-day edge cache).
      url: `${DEMO_BASE}CT_WholeBody_labels.nii.gz?v=1`,
      colormap: 'ts_wholebody',
      table: tsWholeBody,
    },
  },
  {
    id: 'ct-abdopelvis-labels',
    name: 'CT_AbdoPelvis + labels (smaller, 20 MB)',
    url: `${DEMO_BASE}CT_AbdoPelvis.nii.gz?v=2`,
    tf: 'cr_ct_mod',
    labels: {
      url: `${DEMO_BASE}CT_AbdoPelvis_labels.nii.gz?v=2`,
      colormap: 'ts_abdopelvis',
      table: tsAbdoPelvis,
    },
  },
  {
    // Bundled with the dev images. Brain extracted, so its grey and white
    // matter can be told apart from the histogram alone.
    id: 'mr-mni152',
    name: 'MNI152 T1 brain + motor statistics',
    url: '/volumes/mni152.nii.gz',
    tf: 'cr_t1_extracted',
    overlays: [
      {
        url: '/volumes/spmMotor.nii.gz',
        colormap: 'redyell',
        colormapNegative: 'winter',
        calMin: 3,
        calMax: 6,
        calMinNeg: -3,
        calMaxNeg: -6,
      },
    ],
  },
  {
    // Streamlines (as in tract.html's DSI-Studio file) draw as meshes, depth-composited
    // with the cinematic volume; a clip plane opens the brain to show them.
    id: 'mr-mni152-tract',
    name: 'MNI152 T1 brain + streamlines',
    url: '/volumes/mni152.nii.gz',
    tf: 'cr_t1_extracted',
    meshes: [
      { url: '/meshes/TR_S_R.tt.gz', tractOptions: { fiberRadius: 0.5 } },
    ],
    clip: 1,
    // Fainter than the crosshair's default: hidden fibres crowd the brain.
    meshXRay: 0.05,
  },
  {
    // Scalp and skull are not grey or white matter, so the histogram split
    // of 'extracted T1' does not apply: start with the greyscale default.
    id: 'mr-t1-scalp',
    name: 'T1 with scalp (not brain extracted)',
    url: '/volumes/chris_t1.nii.gz',
    tf: 'cr_default',
  },
  {
    id: 'mr-siam',
    name: 'MR T1 brain + SIAM labels',
    url: `${DEMO_BASE}MR_T1_brain.nii.gz?v=1`,
    tf: 'cr_t1_mod',
    labels: {
      url: `${DEMO_BASE}MR_T1_brain_siam.nii.gz?v=1`,
      colormap: 'siam_t1',
      table: siamT1,
    },
  },
]
for (const url of params.getAll('url')) {
  SAMPLES.unshift({
    id: url,
    name: url.split('/').pop(),
    url,
    tf: 'cr_skin_bone',
  })
}
for (const [i, sample] of SAMPLES.entries()) {
  volumeSelect.add(new Option(sample.name, String(i)))
}
const selectedSample = () => SAMPLES[Number(volumeSelect.value)]
// ?sample= takes a sample id (e.g. mr-siam); ids survive reordering and ?url=.
const sampleIndex = SAMPLES.findIndex(
  (sample) => sample.id === params.get('sample'),
)
if (sampleIndex >= 0) volumeSelect.value = String(sampleIndex)
// An unknown ?tf= falls back to the sample's preset rather than an empty selection.
const tfParam = params.get('tf')
tfSelect.value = isPreset(tfParam) ? tfParam : selectedSample().tf
if (params.get('mode')) modeSelect.value = params.get('mode')

/** @type {[string, number, number, number, string][]} */
const SLIDERS = [
  [
    'lightElevation',
    -90,
    90,
    1,
    'Light elevation above view direction (degrees)',
  ],
  ['lightAzimuth', -90, 90, 1, 'Light azimuth around view direction (degrees)'],
  [
    'lightConeDeg',
    1,
    20,
    0.5,
    'Shadow cone half-angle in degrees (wider = softer shadows, faster cones)',
  ],
  ['lightIntensity', 0, 5, 0.1, 'Direct light intensity'],
  ['ambient', 0, 1, 0.01, 'Ambient light intensity (modulated by AO)'],
  ['shadow', 0, 1, 0.01, 'Cast shadow strength (0 disables shadow cones)'],
  ['ao', 0, 1, 0.01, 'Ambient occlusion strength (0 disables AO cones)'],
  ['aoRadiusMM', 1, 40, 1, 'Ambient occlusion reach in mm'],
  [
    'aoConeDeg',
    5,
    60,
    1,
    'AO cone half-angle in degrees (wider = softer, fewer cone steps)',
  ],
  [
    'volumetricDiffuse',
    0,
    1,
    0.01,
    'Normal-free diffuse floor for homogeneous interiors',
  ],
  ['exposure', 0.2, 4, 0.05, 'Exposure before ACES tone mapping'],
  [
    'stepVoxels',
    0.25,
    2,
    0.05,
    'Primary ray step in voxels (smaller = finer, slower)',
  ],
  ['maxFrames', 1, 1024, 1, 'Progressive accumulation frames before stopping'],
  ['specular', 0, 3, 0.05, 'Blinn-Phong specular highlight scale'],
]

/** @type {[number, number, number, number]} */
let background = [0, 0, 0, 1]
const MESH_XRAY = 0.1
const nv1 = new NiiVue({
  backend: params.get('backend') === 'webgl2' ? 'webgl2' : 'webgpu',
  backgroundColor: background,
  // Occluded crosshair arms show faintly, as in vox.clip.html with XRay on.
  meshXRay: MESH_XRAY,
  sliceType: SLICE_TYPE.RENDER,
  isAntiAlias: true,
  // Click a legend colour box to hide/show that region; the name moves the crosshair.
  isLegendToggleEnabled: true,
  isOrientCubeVisible: true,
})
await nv1.attachToCanvas(gl1)
// For scripted checks (e.g. headless screenshots).
window.nv1 = nv1
for (const [name, cmap] of Object.entries(PRESETS)) nv1.addColormap(name, cmap)

const sliders = {}
for (const [key, min, max, step, tip] of SLIDERS) {
  const row = document.createElement('span')
  row.className = 'control'
  row.title = tip
  const label = document.createElement('label')
  label.className = 'control-label'
  label.htmlFor = key
  const input = Object.assign(document.createElement('input'), {
    id: key,
    type: 'range',
    min,
    max,
    step,
    title: tip,
    value: String(params.get(key) ?? nv1.volumeCinematic[key]),
  })
  const out = document.createElement('output')
  out.textContent = input.value
  input.oninput = () => {
    out.textContent = input.value
    nv1.volumeCinematic = { [key]: Number(input.value) }
  }
  label.append(key, out)
  row.append(label, input)
  controls.append(row)
  sliders[key] = input
  if (params.has(key)) input.dispatchEvent(new Event('input'))
}

// Render settings a material table suggests (e.g. stronger AO), shown on the
// sliders. The table's `settings` key is demo-only.
function applySuggestedSettings(settings = {}) {
  for (const [key, value] of Object.entries(settings)) {
    if (!sliders[key]) continue
    sliders[key].value = value
    sliders[key].oninput()
  }
}

// Scans with no negative voxels cannot be CT (air is -1000 HU): magnitude MR
// and the like get a greyscale preset fitted to their own robust range, built
// per volume because their intensity scale is arbitrary.
const isNotCT = (vol) => vol.globalMin >= 0

// Cinematic mode bakes volume 0's colormap across its calMin..calMax. A
// label-calibrated sample (MRI) is calibrated to the table's units, where the
// preset's own window applies; its classic view keeps NiiVue's grey window.
function applyColormap() {
  const vol = nv1.volumes[0]
  if (!vol) return
  const labels = selectedSample().labels
  const isCalibrated = !!labels && 'normalize' in labels.table
  const isCinematic = modeSelect.value === 'cinematic'
  if (!isCalibrated) {
    const build = VOLUME_PRESETS[tfSelect.value]
    if (build) {
      PRESETS[tfSelect.value] = build(vol)
      nv1.addColormap(tfSelect.value, PRESETS[tfSelect.value])
    }
    const cmap = PRESETS[tfSelect.value]
    nv1.setVolume(0, {
      colormap: tfSelect.value,
      calMin: cmap.min,
      calMax: cmap.max,
    })
    return
  }
  // Passing the current window keeps it (a preset's own window would replace it).
  nv1.setVolume(0, {
    colormap: isCinematic ? tfSelect.value : 'gray',
    calMin: vol.calMin,
    calMax: vol.calMax,
  })
}

// A label-calibrated sample is drawn in its table's units, which a preset
// fitted to the scan's raw intensities cannot match: offer only the others.
function syncPresetOptions() {
  const sample = selectedSample()
  const isCalibrated = !!sample.labels && 'normalize' in sample.labels.table
  for (const option of tfSelect.options)
    if (option.value in VOLUME_PRESETS) option.disabled = isCalibrated
  if (isCalibrated && tfSelect.value in VOLUME_PRESETS)
    tfSelect.value = sample.tf
}

let isOwnLoad = false
async function loadVolume() {
  const sample = selectedSample()
  const labels = sample.labels
  if (labels) nv1.addColormap(labels.colormap, labels.table)
  isOwnLoad = true
  try {
    await nv1.loadVolumes([
      { url: sample.url, isColorbarVisible: false },
      ...(labels ? [{ url: labels.url, colormap: labels.colormap }] : []),
      ...(sample.overlays ?? []),
    ])
    await nv1.loadMeshes(sample.meshes ?? [])
    nv1.meshXRay = sample.meshXRay ?? MESH_XRAY
  } finally {
    isOwnLoad = false
  }
  if (sample.clip !== undefined && !params.has('clip')) {
    clipSelect.selectedIndex = sample.clip
    clipSelect.onchange?.()
  }
  labelSelect.hidden = !labels
  nv1.isColorbarVisible = !!sample.overlays
  if (labels) applySuggestedSettings(labels.table.settings)
  syncPresetOptions()
  // A scan that is clearly not CT gets the greyscale default unless ?tf= or
  // the sample chose a preset for scans that are not CT.
  if (
    !labels &&
    isNotCT(nv1.volumes[0]) &&
    !params.has('tf') &&
    !(tfSelect.value in VOLUME_PRESETS)
  )
    tfSelect.value = 'cr_default'
  applyColormap()
}

// The menu's first entry ("labels only") is the demo's default.
labelSelect.onchange = () => {
  nv1.volumeCinematic = { labelMode: labelSelect.value }
}
labelSelect.onchange()

// Clip presets from vox.clip.html: [depth, azimuth, elevation] per plane.
// Depth > 1 disables a plane.
const CLIP_PRESETS = [
  [[2, 180, 20]],
  [[0.1, 180, 20]],
  [
    [0.1, 180, 20],
    [0.1, 0, -20],
  ],
  [
    [0, 90, 0],
    [0, 0, -20],
    [0.1, 0, -90],
  ],
  [
    [0.3, 270, 0],
    [0.3, 90, 0],
    [0, 180, 0],
    [0.1, 0, 0],
  ],
  [
    [0.4, 270, 0],
    [0.4, 90, 0],
    [0.4, 180, 0],
    [0.2, 0, 0],
    [0.1, 0, -90],
  ],
  [
    [0.4, 270, 0],
    [-0.1, 90, 0],
    [0.4, 180, 0],
    [0.2, 0, 0],
    [0.1, 0, -90],
    [0.3, 0, 90],
  ],
]
clipSelect.onchange = () => {
  nv1.setClipPlanes(CLIP_PRESETS[clipSelect.selectedIndex])
  nv1.renderDragMode = clipSelect.selectedIndex ? 'clipPlane' : 'match'
}
cutawayCheck.onchange = () => {
  nv1.isClipPlaneCutaway = cutawayCheck.checked
}
// As in vox.clip.html: alpha 0 draws nothing, > 0 a translucent sheet where
// the cut reveals no tissue, < 0 tints the cut face. ?clipcolor= picks one.
const CLIP_ALPHA = { transparent: 0, translucent: 0.3, shading: -0.2 }
clipColorSelect.value =
  params.get('clipcolor') in CLIP_ALPHA
    ? params.get('clipcolor')
    : 'transparent'
clipColorSelect.onchange = () => {
  const [r, g, b] = nv1.clipPlaneColor
  nv1.clipPlaneColor = [r, g, b, CLIP_ALPHA[clipColorSelect.value]]
}
clipColorSelect.onchange()

let loadError = ''
function applyMode() {
  const isCinematic = modeSelect.value === 'cinematic'
  nv1.volumeRenderMode = isCinematic
    ? VOLUME_RENDER_MODE.CINEMATIC
    : VOLUME_RENDER_MODE.COMPOSITE
  applyColormap()
  const backend = nv1.backend === 'webgpu' ? 'WebGPU' : 'WebGL2'
  modeText.textContent = `${isCinematic ? 'Cinematic' : 'Classic'} (${backend})`
  renderPanel.hidden = !isCinematic
  timeText.textContent = loadError
}
modeSelect.onchange = applyMode

colorBtn.oninput = () => {
  const hex = colorBtn.value
  const [r, g, b] = [1, 3, 5].map(
    (i) => parseInt(hex.slice(i, i + 2), 16) / 255,
  )
  background = [r, g, b, 1]
  nv1.backgroundColor = background
}
const fastLight = params.get('fastlight')
const deferred = params.get('deferred')
const isDeferredLighting =
  deferred === '1' || (deferred === null && fastLight === null)
const isStochasticLighting = !isDeferredLighting && fastLight === '1'
nv1.volumeCinematic = { isDeferredLighting, isStochasticLighting }
fastRenderingCheck.checked = isDeferredLighting || isStochasticLighting
fastRenderingCheck.onchange = () => {
  nv1.volumeCinematic = {
    isDeferredLighting: fastRenderingCheck.checked,
    isStochasticLighting: false,
  }
}
aaCheck.onchange = async () => {
  await nv1.reinitializeView({ isAntiAlias: aaCheck.checked })
}
webgpuCheck.checked = nv1.backend === 'webgpu'
webgpuCheck.onchange = async () => {
  await nv1.reinitializeView({
    backend: webgpuCheck.checked ? 'webgpu' : 'webgl2',
  })
  applyMode()
}
// One load at a time: loadVolumes commits whichever fetch finishes last, so an
// overlapping selection could show a different scan than the one selected.
async function loadSelectedVolume() {
  volumeSelect.disabled = true
  try {
    loadError = ''
    await loadVolume()
  } catch (err) {
    // e.g. a sample not yet on the demo-images main branch (404)
    loadError = `Load failed: ${err.message}`
    console.error(err)
  } finally {
    volumeSelect.disabled = false
    timeText.textContent = loadError
  }
}
// A volume dropped on the canvas replaces NiiVue's; show it with the current
// preset as an unlabelled "(dropped)" sample.
nv1.addEventListener('volumeLoaded', () => {
  const vol = nv1.volumes[0]
  if (isOwnLoad || !vol) return
  // Label-calibrated or label-modulated presets need labels a drop lacks;
  // a scan that is clearly not CT gets the greyscale default.
  if (isNotCT(vol)) tfSelect.value = 'cr_default'
  else if (PRESETS[tfSelect.value].labelBlend || tfSelect.value === 'cr_t1')
    tfSelect.value = 'cr_skin_bone'
  SAMPLES.push({
    id: 'dropped',
    name: `${vol.name} (dropped)`,
    url: '',
    tf: tfSelect.value,
  })
  volumeSelect.add(new Option(SAMPLES.at(-1).name, String(SAMPLES.length - 1)))
  volumeSelect.value = String(SAMPLES.length - 1)
  labelSelect.hidden = true
  syncPresetOptions()
  applyColormap()
})
volumeSelect.onchange = () => {
  // A dropped volume is gone once replaced, so its entry cannot be reloaded.
  for (const option of [...volumeSelect.options]) {
    if (!option.selected && SAMPLES[Number(option.value)].id === 'dropped') {
      option.remove()
    }
  }
  tfSelect.value = selectedSample().tf
  loadSelectedVolume()
}
tfSelect.onchange = applyColormap
saveBtn.onclick = () => nv1.saveBitmap('cinematic.png')

await loadSelectedVolume()
if (params.has('azimuth')) nv1.azimuth = Number(params.get('azimuth'))
if (params.has('elevation')) nv1.elevation = Number(params.get('elevation'))
if (params.has('clip')) clipSelect.selectedIndex = Number(params.get('clip'))
cutawayCheck.checked = params.get('cutaway') === '1'
clipSelect.onchange()
cutawayCheck.onchange()
applyMode()

// GPU ms per refinement frame, averaged by NiiVue over 10 frames after a change.
setInterval(() => {
  const ms = nv1.cinematicFrameMs
  const text = loadError || (ms === null ? '' : `${ms.toFixed(1)} ms/frame`)
  if (timeText.textContent !== text) timeText.textContent = text
}, 250)
