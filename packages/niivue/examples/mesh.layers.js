import NiiVue from '../src/index.ts'

const alphaMode = document.getElementById('alphaMode')
const colorBtn = document.getElementById('colorBtn')
const colormapSelect = document.getElementById('colormapSelect')
const crosshairCheck = document.getElementById('crosshairCheck')
const gl1 = document.getElementById('gl1')
const orientCubeCheck = document.getElementById('orientCubeCheck')
const saveBitmapBtn = document.getElementById('saveBitmapBtn')
const shaderSelect = document.getElementById('shaderSelect')
const sliceType = document.getElementById('sliceType')
const slideMin = document.getElementById('slideMin')
const slideMinNeg = document.getElementById('slideMinNeg')
const slideRange = document.getElementById('slideRange')
const slideRangeNeg = document.getElementById('slideRangeNeg')
const statSelect = document.getElementById('statSelect')
const webgpuCheck = document.getElementById('webgpuCheck')

sliceType.onchange = () => {
  nv1.sliceType = parseInt(sliceType.value, 10)
}

function updateThresholds() {
  const mnNeg = slideMinNeg.value * -0.1
  const mxNeg = mnNeg + slideRangeNeg.value * -0.1
  const mn = slideMin.value * 0.1
  const mx = mn + slideRange.value * 0.1
  const cmapType = alphaMode.selectedIndex
  // With colormapNegative set, a zero negative range (both -Thresh and -Range at
  // 0) makes negative values fully transparent. Leaving calMinNeg/calMaxNeg unset
  // is NOT equivalent: they default to NaN, which falls back to the positive
  // [calMin, calMax] range and mirrors positive thresholds onto negative values.
  const settings = {
    colormap: colormapSelect.value,
    colormapNegative: 'winter',
    calMinNeg: mnNeg,
    calMaxNeg: mxNeg,
    calMin: mn,
    calMax: mx,
    colormapType: cmapType,
  }
  nv1.setMeshLayerProperty(0, 1, settings)
}
slideMin.oninput = () => {
  updateThresholds()
}
slideRange.oninput = () => {
  updateThresholds()
}
slideMinNeg.oninput = () => {
  updateThresholds()
}
slideRangeNeg.oninput = () => {
  updateThresholds()
}
alphaMode.onchange = () => {
  updateThresholds()
}
colormapSelect.onchange = () => {
  updateThresholds()
}
// A NIfTI layer whose voxels are not one per vertex is sampled at each vertex.
// URLs stay in script: the Pages build rewrites /meshes/ only there.
const statUrls = {
  mz3: '/meshes/BrainMesh_ICBM152.lh.motor.mz3',
  nii: '/volumes/spmMotor.nii.gz',
}
statSelect.onchange = async () => {
  // Disabled until the swap ends, so a second change cannot add a layer too.
  statSelect.disabled = true
  try {
    await nv1.removeMeshLayer(0, 1)
    await nv1.addMeshLayer(0, {
      url: statUrls[statSelect.value],
      opacity: 0.7,
    })
    updateThresholds()
  } finally {
    statSelect.disabled = false
  }
}

webgpuCheck.onchange = async function () {
  await nv1.reinitializeView({ backend: this.checked ? 'webgpu' : 'webgl2' })
}

shaderSelect.onchange = () => {
  const meshes = nv1.model.getMeshes()
  if (meshes.length < 1) return
  nv1.setMesh(meshes.length - 1, { shaderType: shaderSelect.value })
}

crosshairCheck.onchange = function () {
  nv1.crosshairWidth = this.checked ? 1 : 0
  nv1.is3DCrosshairVisible = this.checked
}

saveBitmapBtn.onclick = async () => {
  await nv1.saveBitmap('mesh.layers.png')
}

orientCubeCheck.onchange = function () {
  nv1.isOrientCubeVisible = this.checked
}

colorBtn.addEventListener('input', (event) => {
  const hex = event.target.value
  nv1.backgroundColor = [
    parseInt(hex.slice(1, 3), 16) / 255,
    parseInt(hex.slice(3, 5), 16) / 255,
    parseInt(hex.slice(5, 7), 16) / 255,
    1.0,
  ]
})

const nv1 = new NiiVue({
  backgroundColor: [0, 0, 0, 1],
  crosshairWidth: 0,
  is3DCrosshairVisible: false,
  isOrientCubeVisible: false,
})
await nv1.attachToCanvas(gl1)
for (const shader of nv1.meshShaders) {
  const option = document.createElement('option')
  option.value = shader
  option.textContent = shader.charAt(0).toUpperCase() + shader.slice(1)
  shaderSelect.appendChild(option)
}
shaderSelect.value = 'matte'
for (const cmap of nv1.colormapNames('continuous')) {
  const option = document.createElement('option')
  option.value = cmap
  option.textContent = cmap.charAt(0).toUpperCase() + cmap.slice(1)
  if (cmap.toLowerCase() === 'warm') {
    option.selected = true
  }
  colormapSelect.appendChild(option)
}

await nv1.loadMeshes([
  {
    url: '/meshes/BrainMesh_ICBM152.lh.mz3',
    shaderType: 'matte',
    layers: [
      {
        url: '/meshes/BrainMesh_ICBM152.lh.curv',
        colormap: 'gray',
        calMin: 0.3,
        calMax: 0.5,
        opacity: 1,
        isColorbarVisible: false,
      },
      {
        url: statUrls[statSelect.value],
        calMin: 1.5,
        calMax: 5,
        calMinNeg: -1.5,
        calMaxNeg: -2,
        colormap: 'warm',
        colormapNegative: 'winter',
        opacity: 0.7,
      },
    ],
  },
])

nv1.sliceType = 4
updateThresholds()
// Disabled in the HTML until the first statistics layer is on the mesh.
statSelect.disabled = false
