import { cortex, shiny } from '../src/assets/matcaps'
import NiiVue from '../src/index.ts'
import { SHOW_RENDER } from '../src/NVConstants.ts'
import { bindCommonControls, CLIP_PLANE_PRESETS } from './displayControls.js'

const clipSelect = document.getElementById('clipSelect')
const gl1 = document.getElementById('gl1')
const gradSlider = document.getElementById('gradSlider')
const matcapSelect = document.getElementById('matcapSelect')
const sliceType = document.getElementById('sliceType')
const webgpuCheck = document.getElementById('webgpuCheck')

gradSlider.oninput = () => {
  nv1.volumeIllumination = Number(gradSlider.value) / 100
}
matcapSelect.onchange = async () => {
  await nv1.loadMatcap(matcapSelect.value)
}
const nv1 = new NiiVue({
  matcaps: { Cortex: cortex, Shiny: shiny },
  showRender: SHOW_RENDER.ALWAYS,
})
bindCommonControls(nv1, {
  backend: webgpuCheck,
  sliceType,
  clipPresets: clipSelect,
  clipPresetList: CLIP_PLANE_PRESETS.with(1, [[-0.1, 180, 20]]),
  location: document.getElementById('location'),
  locationPrefix: '&nbsp;&nbsp;',
})
await nv1.attachToCanvas(gl1)
sliceType.onchange()
await nv1.loadVolumes([{ url: '/volumes/torso.nii.gz' }])
gradSlider.oninput()
nv1.addColormap('torso', {
  R: [0, 0, 185, 185, 252, 0, 103, 216, 127, 127, 0, 222],
  G: [0, 20, 102, 102, 0, 255, 76, 132, 0, 127, 255, 154],
  B: [0, 152, 83, 83, 0, 0, 71, 105, 127, 0, 255, 132],
  A: [0, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255],
  I: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  labels: [
    'background',
    '1spleen',
    '2kidneyR',
    '3kidneyL',
    '4gallbladder',
    '5esophagus',
    '6Liver',
    '7stomach',
    '8aorta',
    '9inferiorvenacava',
    '10pancreas',
    '11bladder',
  ],
})
nv1.drawColormap = 'torso'
await nv1.loadDrawing('/volumes/torsoLabel.nii.gz')
nv1.drawIsEnabled = false
clipSelect.onchange()
matcapSelect.onchange()
