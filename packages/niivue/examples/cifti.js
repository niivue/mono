import NiiVue, {
  COLORMAP_TYPE,
  MULTIPLANAR_TYPE,
  readCifti,
  SHOW_RENDER,
  SLICE_TYPE,
} from '../src/index.ts'
import {
  meshLabelCentroid,
  volumeLabelCentroid,
} from '../src/view/legendCentroids.ts'
import {
  backendFromUrl,
  bindBackgroundColor,
  bindLocation,
  bindMeshShaders,
  isAntiAlias,
} from './displayControls.js'

const dataset = document.getElementById('dataset')
const surface = document.getElementById('surface')
const shaderSelect = document.getElementById('shaderSelect')
const colorBtn = document.getElementById('colorBtn')
const leftCanvas = document.getElementById('left')
const rightLabel = document.getElementById('rightLabel')
const map = document.getElementById('map')
const local = document.getElementById('local')
const medial = document.getElementById('medial')
const crosshair = document.getElementById('crosshair')
const legend = document.getElementById('legend')
const status = document.getElementById('status')
const views = document.getElementById('views')
const locationText = document.getElementById('location')

const data = 'https://data.niivue.com/cifti/'
const cole = `${data}CortexSubcortex_ColeAnticevic_NetPartition_wSubcorGSR_`
const urls = {
  networks: `${cole}netassignments_LR.dlabel.nii`,
  parcels: `${cole}parcels_LR.dlabel.nii`,
  rsn: `${data}RSN-networks.32k_fs_LR.dlabel.nii`,
  sulc: `${data}S1200.sulc_MSMAll.32k_fs_LR.dscalar.nii`,
  ica: `${data}HCP_restingstate_ICA_d20.dscalar.nii`,
}

const windows = { ica: [0.05, 0.3], sulc: [-1, 1] }

/** @type {import('../src/index.ts').NiiVueOptions} */
const options = {
  isLegendToggleEnabled: true,
  isOrientCubeVisible: false,
  backend: backendFromUrl(),
  isAntiAlias,
  isDragDropEnabled: false,
}
const leftView = new NiiVue(options)
const rightView = new NiiVue(options)
const hemispheres = [leftView, rightView]
const slices = new NiiVue({
  ...options,
  showRender: SHOW_RENDER.NEVER,
  multiplanarType: MULTIPLANAR_TYPE.ROW,
  isLegendVisible: false,
})
window.nv1 = slices
window.nvL = leftView
window.nvR = rightView
bindLocation(slices, locationText)
bindBackgroundColor([...hemispheres, slices], colorBtn)
colorBtn.oninput()
let dense
let hiddenLabels = []
// Kept across cortex-only maps: the crosshair is a fraction of the scene bounds,
// which change with the overlay.
/** @type {[number, number, number]} */
let sliceMM = [12, -16, 4]

// Split the space left after the legend and colorbars. The left canvas
// fills the other half so each surface keeps its own camera and crosshair.
const portrait = matchMedia('(max-aspect-ratio: 4/5)')
function layoutHemispheres() {
  rightView.customLayout = [
    {
      sliceType: SLICE_TYPE.RENDER,
      position: portrait.matches ? [0, 0.5, 1, 0.5] : [0.5, 0, 0.5, 1],
    },
  ]
}
portrait.addEventListener('change', layoutHemispheres)

crosshair.onchange = () => {
  for (const nv of hemispheres) nv.is3DCrosshairVisible = crosshair.checked
  slices.crosshairWidth = crosshair.checked ? 2 : 0
}

// The right canvas owns the legend. A parcel can be entirely outside it,
// and inflated surface coordinates aren't anatomical slice coordinates.
rightView.addEventListener('legendLabelClick', ({ detail }) => {
  const mesh = leftView.meshes[0]
  const left = meshLabelCentroid(mesh, mesh.layers[0], detail.label)
  if (left) leftView.setCrosshairPos(left)
  const overlay = slices.volumes[1]
  if (!overlay) return
  const voxel = volumeLabelCentroid(overlay, detail.label)
  const mm =
    voxel ?? (surface.value === 'midthickness' && (detail.centroid ?? left))
  if (mm) slices.setCrosshairPos(mm)
})

rightView.addEventListener('meshUpdated', async ({ detail }) => {
  if (dataset.disabled || detail.mesh.layers[0].hiddenLabels === hiddenLabels)
    return
  hiddenLabels = detail.mesh.layers[0].hiddenLabels
  await leftView.setMeshLayerProperty(0, 0, { hiddenLabels })
  if (slices.volumes[1]) await slices.setVolume(1, { hiddenLabels })
})

medial.onchange = () => {
  for (const [i, nv] of hemispheres.entries()) {
    nv.azimuth = (i === 0) === medial.checked ? 270 : 90
    nv.elevation = 0
  }
}
legend.onchange = () => {
  rightView.isLegendVisible = legend.checked
}

async function loadSurfaces() {
  await Promise.all(
    hemispheres.map(async (nv, i) => {
      const side = i === 0 ? 'L' : 'R'
      await nv.loadMeshes({
        url: `${data}S1200.${side}.${surface.value}_MSMAll.32k_fs_LR.surf.gii`,
        shaderType: shaderSelect.value,
        isLegendVisible: i === 1,
      })
      nv.sliceType = SLICE_TYPE.RENDER
    }),
  )
  medial.onchange()
  legend.onchange()
}

async function showMap() {
  if (hemispheres.some((nv) => !nv.meshes.length)) await loadSurfaces()
  const t = map.selectedIndex
  const layers = hemispheres.map((nv) => {
    const mesh = nv.meshes[0]
    return dense.surface(
      mesh.anatomicalStructurePrimary,
      mesh.positions.length / 3,
      t,
    )
  })
  const volume = dense.volume(t)
  const isLabel = !!layers[0].colormapLabel
  const ranges = volume ? [...layers, volume] : layers
  const min = Math.min(...ranges.map((l) => l.globalMin))
  const max = Math.max(...ranges.map((l) => l.globalMax))
  let settings = {}
  if (isLabel) {
    // The legend skips transparent labels: clear those this map never uses.
    const table = layers[1].colormapLabel
    const lut = table.lut.slice()
    const used = new Set(volume?.img ?? [])
    for (const { values } of layers) for (const v of values) used.add(v)
    for (let i = 0; i < lut.length / 4; i++)
      if (!used.has(table.min + i)) lut[i * 4 + 3] = 0
    layers[1].colormapLabel = { ...table, lut }
  } else {
    const isSigned = volume && min < 0
    const [calMin, calMax] =
      windows[dataset.value] ??
      (isSigned ? [0, Math.max(-min, max)] : [min, max])
    settings = isSigned
      ? { colormap: 'warm', colormapNegative: 'winter', calMin, calMax }
      : {
          colormap: 'viridis',
          colormapType: COLORMAP_TYPE.MIN_TO_MAX,
          isTransparentBelowCalMin: false,
          calMin,
          calMax,
        }
  }
  rightView.isColorbarVisible = !isLabel
  views.classList.toggle('cortex', !volume)
  legend.disabled = !isLabel
  for (const [i, nv] of hemispheres.entries()) {
    const layer = {
      ...layers[i],
      ...settings,
      hiddenLabels,
      opacity: 1,
      isColorbarVisible: i === 1 && !isLabel,
    }
    if (nv.meshes[0].layers.length) await nv.setMeshLayerProperty(0, 0, layer)
    else await nv.addMeshLayer(0, layer)
  }
  if (volume && !slices.volumes.length) {
    await slices.loadVolumes([
      {
        url: '/volumes/mni152.nii.gz',
        calMin: 30,
        calMax: 80,
        isColorbarVisible: false,
      },
    ])
  }
  if (slices.volumes.length > 1) {
    sliceMM = slices.getCrosshairPos()
    await slices.removeVolume(1)
  }
  if (volume) {
    await slices.addVolume({
      ...volume,
      ...settings,
      hiddenLabels,
      opacity: 0.9,
      isColorbarVisible: false,
    })
    slices.setCrosshairPos(sliceMM)
  }
  locationText.hidden = !volume
  status.textContent = volume ? 'Subcortex · MNI152' : 'Cortex only'
}

async function loadData(file) {
  let buffer
  if (file) {
    if (/\.dconn\.nii(\.gz)?$/i.test(file.name))
      throw new Error('Choose a dense scalar, label or series file')
    buffer = await file.arrayBuffer()
  } else {
    const response = await fetch(urls[dataset.value])
    if (!response.ok) throw new Error(response.statusText)
    buffer = await response.arrayBuffer()
  }
  dense = await readCifti(buffer)
  const series = dense.series
  map.replaceChildren()
  for (let t = 0; t < dense.frames; t++) {
    const name = series
      ? `${t + 1} · ${series.start + t * series.step} ${series.unit.toLowerCase()}`
      : dense.mapNames[t]
    map.add(new Option(name))
  }
}

async function update(load) {
  status.textContent = 'Loading…'
  views.inert = true
  if (load !== loadSurfaces) hiddenLabels = []
  for (const el of [dataset, local, surface, shaderSelect, map])
    el.disabled = true
  try {
    await load?.()
    await showMap()
    views.hidden = false
  } catch (e) {
    status.textContent = String(e)
    dataset.selectedIndex = -1
    map.replaceChildren()
    local.value = ''
    views.hidden = true
    locationText.hidden = true
  } finally {
    views.inert = false
    dataset.disabled = local.disabled = false
    map.disabled = map.length < 2
    surface.disabled = shaderSelect.disabled = !map.length
  }
}

map.onchange = () => update()
surface.onchange = () => update(loadSurfaces)
dataset.onchange = () => {
  local.value = ''
  return update(() => loadData())
}
local.onchange = () => {
  if (!local.files.length) return
  dataset.selectedIndex = -1
  return update(() => loadData(local.files[0]))
}
document.getElementById('about').onclick = () =>
  window.alert(
    'Dense CIFTI maps share one index across cortex and subcortex. Click a legend name to center each view containing that label. Click a color to hide or show the label across views, or double-click to isolate it.\n\nDrag the hemispheres to rotate, scroll the slices, or open an fs_LR 32k .dlabel, .dscalar or .dtseries NIfTI file locally.\n\nHCP S1200 surfaces and sulcal depth, Cole-Anticevic Brain-wide Network Partition and resting-state networks via hcp-utils. ICA maps from HCPpipelines. Data were provided in part by the Human Connectome Project, WU-Minn Consortium. Sources, terms and citations: data.niivue.com/cifti/README.md',
  )
await update(async () => {
  await Promise.all([
    leftView.attachToCanvas(leftCanvas),
    rightView.attachToCanvas(document.getElementById('right')),
    slices.attachToCanvas(document.getElementById('slices')),
  ])
  layoutHemispheres()
  rightView.registerOverlayRenderer({
    drawOverlay({ dpr }) {
      const [x, y, width, height] = rightView.getScreenTiles()[0]
        ?.leftTopWidthHeight ?? [0, 0, 0, 0]
      leftCanvas.style.width = `${width / dpr}px`
      leftCanvas.style.height = `${height / dpr}px`
      rightLabel.style.transform = `translate(${x / dpr}px, ${y / dpr}px)`
    },
  })
  bindMeshShaders(leftView, shaderSelect, {
    initial: 'phong',
    target: (shaderType) => {
      for (const nv of hemispheres) nv.setMesh(0, { shaderType })
    },
  })
  await Promise.all([loadSurfaces(), loadData()])
})
