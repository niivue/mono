import NiiVue, { VOLUME_RENDER_MODE } from '../src/index.ts'
import { bindCommonControls } from './displayControls.js'

const aboutBtn = document.getElementById('aboutBtn')
const clipBtn = document.getElementById('clipBtn')
const gl1 = document.getElementById('gl1')
const paqdSelect = document.getElementById('paqdSelect')
const renderMode = document.getElementById('renderMode')
const webgpuCheck = document.getElementById('webgpuCheck')

paqdSelect.onchange = function () {
  const _index = this.selectedIndex
  /** @type {[number, number, number, number]} */
  let paqdUniforms = [0.3, 0.5, 0.5, 1.0]
  switch (this.value) {
    case 'rim':
      paqdUniforms = [0.2, 0.7, 0.9, 0.4]
      break
    case 'opaque':
      paqdUniforms = [0.01, 0.5, 0.5, 1.0]
      break
    case 'translucent':
      paqdUniforms = [0.01, 0.5, 0.25, 0.4]
      break
  }
  nv1.volumePaqdUniforms = paqdUniforms
  nv1.updateGLVolume()
}
const RENDER_MODES = {
  volume: VOLUME_RENDER_MODE.COMPOSITE,
  mip: VOLUME_RENDER_MODE.MAXIMUM,
  slices: VOLUME_RENDER_MODE.SLICES,
  'cinematic-faster': VOLUME_RENDER_MODE.CINEMATIC,
  'cinematic-better': VOLUME_RENDER_MODE.CINEMATIC,
}
renderMode.onchange = () => {
  nv1.volumeCinematic = {
    isDeferredLighting: renderMode.value === 'cinematic-faster',
  }
  nv1.volumeRenderMode = RENDER_MODES[renderMode.value]
}
clipBtn.onclick = () => {
  if (Math.abs(nv1.getClipPlaneDepthAziElev()[0]) >= 1) {
    nv1.setClipPlane([0.0, 180, 30])
    nv1.renderDragMode = 'clipPlane'
  } else {
    nv1.setClipPlane([2, 180, 30])
    nv1.renderDragMode = 'match'
  }
}
aboutBtn.onclick = () => {
  window.alert(
    'Probabilistic atlas of the cerebellum PMID: 19457380 DOI: 10.1016/j.neuroimage.2009.01.045',
  )
}

// Click a legend colour box to hide/show that region, double-click to show only
// it; the name moves the crosshair.
const nv1 = new NiiVue({
  backgroundColor: [0.1, 0.1, 0.2, 1],
  is3DCrosshairVisible: true,
  isLegendToggleEnabled: true,
})
bindCommonControls(nv1, {
  backend: webgpuCheck,
  location: document.getElementById('location'),
  locationPrefix: '\u00a0\u00a0',
})
await nv1.attachToCanvas(gl1)
nv1.showRender = 1
await nv1.loadVolumes([
  { url: '/volumes/MNI152NLin6AsymC.nii.gz' },
  { url: '/volumes/atl-Anatom.nii.gz' },
  { url: '/volumes/spmMotor.nii.gz', colormap: 'warm', calMin: 4, calMax: 8 },
])
// The label table is the only remote asset here. If it can't be reached the
// atlas still renders in its default colors, so report the loss and carry on
// rather than letting the rejection strand the rest of the setup below.
try {
  await nv1.addColormapFromUrl(
    'https://niivue.github.io/niivue-demo-images/Cerebellum/atl-Anatom.json',
  )
  await nv1.setVolume(1, { colormap: 'atl-Anatom' })
} catch (err) {
  console.error('loading the atlas labels failed', err)
  document.getElementById('location').textContent =
    `  Could not load the atlas labels: ${err?.message ?? err}`
}
nv1.volumeIllumination = 0.4
nv1.isColorbarVisible = true
nv1.setVolume(0, { isColorbarVisible: false })
nv1.setVolume(1, { isColorbarVisible: false })
paqdSelect.onchange()
renderMode.onchange() // a reload can restore the menu's choice
