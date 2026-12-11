import NiiVue from '../src/index.ts'
import { bindCommonControls } from './displayControls.js'

export async function initAtlasDemo({
  els,
  volumes,
  colormapUrl,
  colormapName,
  aboutText,
}) {
  const {
    aboutBtn,
    colorBtn,
    colorbarCheck,
    darkCheck,
    gl1,
    legendCheck,
    location,
    nearestCheck,
    opacitySlider,
    webgpuCheck,
  } = els
  const nv1 = new NiiVue({
    backgroundColor: [0.3, 0.3, 0.5, 1],
    isLegendToggleEnabled: true,
  })
  bindCommonControls(nv1, {
    backend: webgpuCheck,
    backgroundColor: colorBtn,
    location,
    locationPrefix: '&nbsp;&nbsp;',
  })
  nearestCheck.onclick = function () {
    nv1.setVolume(1, { isNearestInterpolation: this.checked })
  }
  darkCheck.onclick = function () {
    nv1.volumeIsAlphaClipDark = this.checked
  }
  opacitySlider.oninput = function () {
    nv1.setVolume(1, { opacity: this.value * 0.01 })
  }
  legendCheck.onchange = async function () {
    await nv1.setVolume(1, { isLegendVisible: this.checked })
  }
  colorbarCheck.onclick = function () {
    nv1.isColorbarVisible = this.checked
  }
  aboutBtn.onclick = () => {
    window.alert(aboutText)
  }

  await nv1.attachToCanvas(gl1)
  nv1.showRender = 1
  await nv1.loadVolumes(volumes)
  await nv1.addColormapFromUrl(colormapUrl)
  await nv1.setVolume(1, { colormap: colormapName })
  darkCheck.onclick()
  opacitySlider.oninput()
  return nv1
}
