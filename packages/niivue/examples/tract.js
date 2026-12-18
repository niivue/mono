import { ubuntu } from '../src/assets/fonts'
import { cortex } from '../src/assets/matcaps'
import NiiVue from '../src/index.ts'
import { bindCommonControls, bindMeshShaders } from './displayControls.js'

const gl1 = document.getElementById('gl1')

const decimation = document.getElementById('decimation')
const fiberColor = document.getElementById('fiberColor')
const fileSelect = document.getElementById('fileSelect')
const radius = document.getElementById('radius')
const shaderSelect = document.getElementById('shaderSelect')
const sides = document.getElementById('sides')
const sliceType = document.getElementById('sliceType')
const webgpuCheck = document.getElementById('webgpuCheck')
const xrayCheck = document.getElementById('xrayCheck')

// DSI-Studio TinyTrack (.tt.gz) shows inside a cut-away MNI152 brain, cyan
// when colored as Fixed (the retired tract.dsi.html redirects here).
const TINYTRACK = 'TR_S_R.tt.gz'

async function setTract(options) {
  if (nv1.meshes.length > 0) await nv1.setTractOptions(0, options)
}
async function loadFile(file) {
  const isTinyTrack = file === TINYTRACK
  await nv1.loadVolumes(isTinyTrack ? [{ url: '/volumes/mni152.nii.gz' }] : [])
  nv1.setClipPlanes(
    isTinyTrack
      ? [
          [0.2, 180, 80],
          [-0.15, 0, -80],
        ]
      : [],
  )
  await nv1.loadMeshes([
    {
      url: `/meshes/${file}`,
      ...(isTinyTrack && { rgba255: [0, 255, 255, 255] }),
      tractOptions: {
        fiberRadius: parseFloat(radius.value),
        fiberSides: parseInt(sides.value, 10),
        decimation: parseInt(decimation.value, 10),
        colorBy: fiberColor.value,
      },
    },
  ])
}
radius.oninput = () => setTract({ fiberRadius: parseFloat(radius.value) })
sides.oninput = () => setTract({ fiberSides: parseInt(sides.value, 10) })
decimation.oninput = () =>
  setTract({ decimation: parseInt(decimation.value, 10) })
fiberColor.onchange = () => setTract({ colorBy: fiberColor.value })
xrayCheck.onchange = () => {
  nv1.meshXRay = +xrayCheck.checked * 0.05
}

const nv1 = new NiiVue({
  backgroundColor: [0.15, 0.15, 0.25, 1],
  font: ubuntu,
  matcaps: { cortex },
})
bindCommonControls(nv1, { backend: webgpuCheck, sliceType })
await nv1.attachToCanvas(gl1)
bindMeshShaders(nv1, shaderSelect)
nv1.sliceType = 4 // render
nv1.clipPlaneColor = [0, 0, 0, 0]
const urlFile = new URLSearchParams(window.location.search).get('file')
if ([...fileSelect.options].some((o) => o.value === urlFile)) {
  fileSelect.value = urlFile
}
// Disabled while a file loads, so a quick second pick cannot get this file's
// underlay, clip planes or colour.
fileSelect.onchange = async () => {
  fileSelect.disabled = true
  try {
    await loadFile(fileSelect.value)
  } catch (err) {
    // The old tract may already be dropped, so clear the scene and the menu:
    // any file, this one included, can then be picked again.
    await nv1.removeAllMeshes()
    await nv1.loadVolumes([])
    nv1.setClipPlanes([])
    fileSelect.selectedIndex = -1
    console.error(err)
  } finally {
    fileSelect.disabled = false
  }
}
await fileSelect.onchange()
