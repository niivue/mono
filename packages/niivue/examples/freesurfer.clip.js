import NiiVue from '../src/index.ts'
import { bindLocation } from './displayControls.js'

const gl1 = document.getElementById('gl1')

const dxSlider = document.getElementById('dxSlider')
const radioCheck = document.getElementById('radioCheck')
const segCheck = document.getElementById('segCheck')
const locationEl = document.getElementById('location')
const webgpuCheck = document.getElementById('webgpuCheck')

dxSlider.oninput = function () {
  let dx = parseFloat(this.value)
  if (dx > 10) dx = Infinity
  nv1.meshThicknessOn2D = dx
}
// SynthSeg (Billot et al. 2023) of this brain. A FreeSurfer segmentation
// (aseg, aparc+aseg, synthseg, ...) loads with FreeSurfer's colour table and
// structure names, shown in the legend and the location readout.
segCheck.onchange = async function () {
  segCheck.disabled = true
  try {
    if (this.checked) {
      await nv1.addVolume({
        url: 'https://data.niivue.com/fs/brainmask_synthseg.mgz',
        opacity: 0.5,
      })
    } else {
      await nv1.removeVolume(1)
    }
  } catch (err) {
    this.checked = !this.checked
    console.error(err)
  } finally {
    segCheck.disabled = false
    locationEl.textContent = '\u00a0' // names the old volumes until a click
  }
}
radioCheck.onclick = function () {
  nv1.isRadiological = this.checked
}
webgpuCheck.onchange = async function () {
  await nv1.reinitializeView({ backend: this.checked ? 'webgpu' : 'webgl2' })
}
const nv1 = new NiiVue({
  backgroundColor: [0.3, 0.2, 0.4, 1],
  isDragDropEnabled: false,
  // Click a legend swatch to hide or show a structure, its name to go there.
  isLegendToggleEnabled: true,
})
await nv1.attachToCanvas(gl1)
bindLocation(nv1, locationEl)
nv1.setClipPlanes([[0.1, 180, 20]])
await nv1.loadVolumes([{ url: '/volumes/fs/brainmask.mgz' }])
segCheck.disabled = false // the overlay needs the brain loaded first
await nv1.loadMeshes([
  { url: '/meshes/fs/rh.pial', color: [0.8, 0.6, 1.0, 1.0] },
])
