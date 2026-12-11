import { ubuntu } from '../src/assets/fonts'
import { cortex, shiny } from '../src/assets/matcaps'
import NiiVue from '../src/index.ts'
import { SHOW_RENDER } from '../src/NVConstants.ts'
import {
  bindCommonControls,
  bindMeshShaders,
  isWebKit,
} from './displayControls.js'

const animateCheck = document.getElementById('animateCheck')
const antiAliasCheck = document.getElementById('antiAliasCheck')
const checkCutaway = document.getElementById('checkCutaway')
const clipSelect = document.getElementById('clipSelect')
const colorBtn = document.getElementById('colorBtn')
const colorSelect = document.getElementById('colorSelect')
const colorbarCheck = document.getElementById('colorbarCheck')
const colormapSelect = document.getElementById('colormapSelect')
const cborCheck = document.getElementById('cborCheck')
const connectomeSlider = document.getElementById('connectomeSlider')
const crosshairCheck = document.getElementById('crosshairCheck')
const dprSelect = document.getElementById('dprSelect')
const fpsCounter = document.getElementById('fpsCounter')
const gl1 = document.getElementById('gl1')
const gradSlider = document.getElementById('gradSlider')
const matcapSelect = document.getElementById('matcapSelect')
const meshOpacitySlider = document.getElementById('meshOpacitySlider')
const meshSelect = document.getElementById('meshSelect')
const orientCheck = document.getElementById('orientCheck')
const radioCheck = document.getElementById('radioCheck')
const saveBtn = document.getElementById('saveBtn')
const saveMeshBtn = document.getElementById('saveMeshBtn')
const saveVolBtn = document.getElementById('saveVolBtn')
const shaderSelect = document.getElementById('shaderSelect')
const sliceType = document.getElementById('sliceType')
const tractCheck = document.getElementById('tractCheck')
const volumeSelect = document.getElementById('volumeSelect')
const webgpuCheck = document.getElementById('webgpuCheck')
const xraySlide = document.getElementById('xraySlide')

let isAnimating = false
let azimuth = 0
const elevation = 15
let lastTime = performance.now()
let frameCount = 0

saveBtn.onclick = () => {
  nv1.saveDocument('myScene.nvd')
}
saveMeshBtn.onclick = () => {
  nv1.saveMesh(0, cborCheck.checked ? 'myMesh.iwm.cbor' : 'myMesh.mz3')
}

saveVolBtn.onclick = () => {
  nv1.saveVolume({
    filename: cborCheck.checked ? 'myImage.iwi.cbor' : 'myImage.nii.gz',
  })
}

function animate(currentTime) {
  if (!isAnimating) return
  frameCount++
  const elapsed = currentTime - lastTime
  if (elapsed >= 1000) {
    const fps = Math.round((frameCount * 1000) / elapsed)
    fpsCounter.textContent = `FPS: ${fps}`
    frameCount = 0
    lastTime = currentTime
  }
  azimuth = (azimuth + 1) % 360
  nv1.azimuth = azimuth
  nv1.elevation = elevation
  requestAnimationFrame(animate)
}

animateCheck.onclick = () => {
  const wasAnimating = isAnimating
  isAnimating = animateCheck.checked
  if (isAnimating && !wasAnimating) {
    lastTime = performance.now()
    frameCount = 0
    requestAnimationFrame(animate)
  } else if (!isAnimating) {
    fpsCounter.textContent = 'FPS: --'
  }
}

xraySlide.oninput = function () {
  nv1.meshXRay = this.value * 0.01
}

crosshairCheck.onclick = function () {
  nv1.is3DCrosshairVisible = this.checked
  nv1.crosshairWidth = this.checked ? 2 : 0
}

radioCheck.onclick = function () {
  nv1.isRadiological = this.checked
}

checkCutaway.onclick = function () {
  nv1.isClipPlaneCutaway = this.checked
}

colorbarCheck.onclick = function () {
  nv1.isColorbarVisible = this.checked
}

orientCheck.onclick = function () {
  nv1.isOrientCubeVisible = this.checked
  nv1.isOrientationTextVisible = this.checked
}

const parseNames = (input) => {
  if (!input || input === 'none') return []
  return input
    .split('+')
    .map((n) => n.trim())
    .filter(Boolean)
}

// Surface meshes (kind 'mesh') are swapped by meshSelect; the connectome and tract persist
const meshIndices = (kind) =>
  nv1.meshes.flatMap((m, i) => (m.kind === kind ? [i] : []))

meshSelect.onchange = async () => {
  for (const i of meshIndices('mesh').reverse()) await nv1.removeMesh(i)
  for (const n of parseNames(meshSelect.value)) {
    await nv1.addMesh({
      url: `/meshes/${n}.mz3`,
      opacity: Number(meshOpacitySlider.value) * 0.01,
      color: [1, 0.8, 1, 0.9],
      shaderType: shaderSelect.value,
    })
  }
}

// 0 unloads; otherwise scales nodes and edges, 3 matching the defaults (nodeScale 3, edgeScale 1)
connectomeSlider.oninput = async function () {
  const scale = Number(this.value)
  const connectomeOptions = { nodeScale: scale, edgeScale: scale / 3 }
  const [i] = meshIndices('connectome')
  if (scale === 0) {
    if (i !== undefined) await nv1.removeMesh(i)
  } else if (i === undefined) {
    await nv1.addMesh({ url: '/meshes/connectome.jcon', connectomeOptions })
  } else {
    await nv1.setConnectomeOptions(i, connectomeOptions)
  }
}

tractCheck.onclick = function () {
  for (const i of meshIndices('tract'))
    nv1.setMesh(i, { visible: this.checked })
}

volumeSelect.onchange = async () => {
  nv1.removeAllVolumes()
  if (volumeSelect.value === 'none') {
    return
  }
  const names = parseNames(volumeSelect.value)
  for (let i = 0; i < names.length; i++) {
    const name = names[i]
    const path = `/volumes/${name}.nii.gz`
    const clr = colormapSelect.value
    const opts = { colormap: clr }
    if (i === 1) {
      opts.colormap = 'warm'
      opts.calMin = 3
      opts.calMax = 6
    }

    await nv1.addVolume({ url: path, ...opts })
  }
}

colormapSelect.onchange = async () => {
  nv1.setVolume(0, { colormap: colormapSelect.value })
}

matcapSelect.onchange = async () => {
  await nv1.loadMatcap(matcapSelect.value)
}

gradSlider.oninput = () => {
  nv1.volumeIllumination = Number(gradSlider.value) / 100
  matcapSelect.disabled = Number(gradSlider.value) < 1
}

dprSelect.onchange = async () => {
  let v = dprSelect.value.trim()
  if (v.toLowerCase() === 'auto') v = '-1'
  nv1.devicePixelRatio = parseFloat(v)
}

meshOpacitySlider.oninput = () => {
  for (const i of meshIndices('mesh'))
    nv1.setMesh(i, { opacity: Number(meshOpacitySlider.value) * 0.01 })
}

antiAliasCheck.onchange = async () => {
  await nv1.reinitializeView({ isAntiAlias: antiAliasCheck.checked })
}

antiAliasCheck.checked = !isWebKit
const api = webgpuCheck.checked ? 'webgpu' : 'webgl2'
const nv1 = new NiiVue({
  backend: api,
  isAntiAlias: antiAliasCheck.checked,
  backgroundColor: [1, 1, 1, 1],
  font: ubuntu,
  matcaps: { Cortex: cortex, Shiny: shiny },
  showRender: SHOW_RENDER.ALWAYS,
  logLevel: 'debug',
})
bindCommonControls(nv1, {
  backend: webgpuCheck,
  sliceType,
  backgroundColor: colorBtn,
  clipPresets: clipSelect,
  clipColor: colorSelect,
  clipAlphas: [0.0, 0.4, -0.2],
})
//const nv1 = new NiiVue({ backend: 'webgl2', backgroundColor: [1, 1, 1, 1] })
await nv1.attachToCanvas(gl1)

bindMeshShaders(nv1, shaderSelect, {
  target: (shaderType) => {
    for (const i of meshIndices('mesh')) nv1.setMesh(i, { shaderType })
  },
})
for (const cmap of nv1.colormapNames('continuous')) {
  const option = document.createElement('option')
  option.value = cmap
  option.textContent = cmap.charAt(0).toUpperCase() + cmap.slice(1)
  if (cmap.toLowerCase() === 'gray') {
    option.selected = true
  }
  colormapSelect.appendChild(option)
}

//nv1.setClipPlaneDepthAziElev(0, 0, 0)
nv1.volumeIsAlphaClipDark = true
gradSlider.oninput()
await meshSelect.onchange()
//await volumeSelect.onchange()
clipSelect.onchange()
//nv1.setClipPlane([-0.15, 180, 30])
//nv1.setClipPlane([0, -90, 0])
await volumeSelect.onchange()
//nv1.setClipPlane([0.2, 0, 0])
checkCutaway.onclick()
//nv1.setCrosshairPos([25, 33, 48])
//nv1.colorSelect.onchange()
colorSelect.onchange()
await connectomeSlider.oninput()
await nv1.addMesh({
  url: '/meshes/TR_S_R.tt.gz',
  rgba255: [0, 255, 255, 255],
  tractOptions: { fiberRadius: 0.5 },
})
