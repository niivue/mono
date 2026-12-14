import NiiVue from '../src/index.ts'
import { bindCommonControls } from './displayControls.js'

export async function initModulateDemo({
  volumes,
  crosshairVox,
  afterLoad = undefined,
  els,
}) {
  const { check, mode, slide, slideX, webgpuCheck, location } = els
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
  await nv1.loadVolumes(volumes)
  if (afterLoad) await afterLoad(nv1)
  nv1.crosshairPos = nv1.vox2frac(crosshairVox)

  function minMax() {
    const mn = 0.01 * slide.value
    const mx = 0.01 * slideX.value
    nv1.volumes[0].calMin = Math.min(mn, mx)
    nv1.volumes[0].calMax = Math.max(mn, mx)
    nv1.updateGLVolume()
  }
  slide.oninput = minMax
  slideX.oninput = minMax

  check.onchange = function () {
    nv1.volumeIsAlphaClipDark = this.checked
    nv1.updateGLVolume()
  }
  mode.onchange = async () => {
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
  mode.onchange()
  check.onchange()
  return nv1
}
