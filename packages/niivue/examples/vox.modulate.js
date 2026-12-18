import NiiVue from '../src/index.ts'
import { bindCommonControls, bindVolumeSelect } from './displayControls.js'

const check = document.getElementById('check')
const formatSelect = document.getElementById('formatSelect')
const location = document.getElementById('location')
const mode = document.getElementById('mode')
const slide = document.getElementById('slide')
const slideX = document.getElementById('slideX')
const webgpuCheck = document.getElementById('webgpuCheck')

// The same DTI fit saved by FSL (NIfTI) and AFNI (detached .HEAD/.BRIK).
const FORMATS = {
  fsl: {
    volumes: [
      { url: '/volumes/FA.nii.gz', opacity: 1 },
      { url: '/volumes/V1.nii.gz', opacity: 1 },
    ],
    crosshairVox: [41, 46, 28],
  },
  // Given only the .HEAD URL, NiiVue finds the .BRIK(.gz) beside it. AFNI
  // lacks NIfTI intent codes, so convert the V1 vectors explicitly.
  afni: {
    volumes: [
      { url: '/volumes/afni/DT_FA+orig.HEAD', opacity: 1 },
      { url: '/volumes/afni/DT_V1+orig.HEAD', opacity: 1 },
    ],
    crosshairVox: [64, 60, 45],
    afterLoad: (nv) => nv.loadImgV1(1, false, true),
  },
}

const nv1 = new NiiVue({
  backgroundColor: [0.0, 0.0, 0.2, 1],
  is3DCrosshairVisible: true,
  crosshairWidth: 1,
  isSnapToVoxelCenters: true,
})
bindCommonControls(nv1, {
  backend: webgpuCheck,
  location,
  locationPrefix: '\u00a0\u00a0',
})
await nv1.attachTo('gl1')
nv1.volumeIsNearestInterpolation = true

function minMax() {
  const mn = 0.01 * slide.value
  const mx = 0.01 * slideX.value
  nv1.volumes[0].calMin = Math.min(mn, mx)
  nv1.volumes[0].calMax = Math.max(mn, mx)
  nv1.updateGLVolume()
}
async function applyMode() {
  const idx = mode.selectedIndex
  if (idx === 0) {
    await nv1.setVolume(0, { opacity: 1.0 })
    await nv1.setVolume(1, { opacity: 0.0 })
  } else if (idx <= 2) {
    await nv1.setVolume(0, { opacity: 0.0 })
    await nv1.setVolume(1, { opacity: 1.0 })
  } else {
    await nv1.setVolume(0, { opacity: 1.0 })
    await nv1.setVolume(1, { opacity: 1.0 })
  }
  await nv1.setModulationImage(
    nv1.volumes[1].id,
    idx === 2 || idx === 4 ? nv1.volumes[0].id : '',
  )
  nv1.volumeIsV1SliceShader = idx > 2
}
check.onchange = () => {
  nv1.volumeIsAlphaClipDark = check.checked
  nv1.updateGLVolume()
}
check.onchange()
// ?format=afni opens the AFNI files (the retired vox.modulate.afni.html
// redirects here).
const urlFormat = new URLSearchParams(window.location.search).get('format')
if (urlFormat in FORMATS) formatSelect.value = urlFormat
// The menu is disabled while a format loads, and a failed load keeps the
// shown pair and its menu entry.
await bindVolumeSelect(formatSelect, async (value) => {
  const format = FORMATS[value]
  await nv1.loadVolumes(format.volumes)
  if (format.afterLoad) await format.afterLoad(nv1)
  nv1.crosshairPos = nv1.vox2frac(format.crosshairVox)
  // New volumes open on their own FA window, as on first load.
  slide.value = '0'
  slideX.value = '100'
  await applyMode()
  // Bound once the volumes they edit exist (a failed first load leaves none).
  slide.oninput = minMax
  slideX.oninput = minMax
  mode.onchange = applyMode
})
