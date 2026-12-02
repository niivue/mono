import NiiVue, {
  measureAnnotation,
  type RulerLabelStyle,
  SLICE_TYPE,
} from '@niivue/niivue'
import { ubuntu } from '@niivue/niivue/assets/fonts'
import type { Demo } from './types'

// Community MSDF fonts from github.com/niivue/fonts (served with CORS); v2/
// atlases have the wide distance range NiiVue's one-copy outlines need.
const FONTS = 'https://raw.githubusercontent.com/niivue/fonts/main/fonts/v2/'

const demo: Demo = async (canvas, { ui, asset }) => {
  const nv = new NiiVue({
    sliceType: SLICE_TYPE.AXIAL,
    isColorbarVisible: true,
    isRulerVisible: true, // the scale bar
    fontColor: [1, 1, 1, 1],
    // Drawn sizes, so the sliders start right: the 0 defaults are automatic.
    rulerFontSize: 13,
    rulerTickWidth: 2 * devicePixelRatio,
  })
  await nv.attachToCanvas(canvas)
  await nv.loadVolumes([{ url: asset('volumes/mni152.nii.gz') }])
  // A 60 mm measurement on the slice shown.
  const z = nv.getCrosshairPos()[2]
  const line = measureAnnotation(
    [
      [-30, 10, z],
      [30, 10, z],
    ],
    SLICE_TYPE.AXIAL,
    { fillColor: [1, 1, 0, 1], strokeColor: [1, 1, 0, 1], strokeWidth: 2 },
  )
  if (line) nv.addAnnotation(line)
  const show = ui.status()
  nv.addEventListener('locationChange', (e) => show(e.detail.string))

  const fontSelect = ui.select(
    'Font',
    ['Ubuntu', 'UbuntuBold', 'Roboto-Regular', 'Garamond', 'GaramondBold'],
    'Ubuntu',
    async (name) => {
      fontSelect.disabled = true // one change at a time
      const atlas = `${FONTS}${name}.png`
      const metrics = `${FONTS}${name}.json`
      const change =
        name === 'Ubuntu'
          ? nv.setFont(ubuntu)
          : nv.setFontFromUrl({ atlas, metrics })
      await change.finally(() => {
        fontSelect.disabled = false
      })
    },
  )
  ui.slider('Size', 8, 32, nv.fontMinSize, (v) => {
    nv.fontMinSize = v
  })
  ui.select('Ruler text', ['boxed', 'along'], nv.rulerLabelStyle, (v) => {
    nv.rulerLabelStyle = v as RulerLabelStyle
  })
  ui.slider('Ruler text size', 8, 40, nv.rulerFontSize, (v) => {
    nv.rulerFontSize = v
  })
  ui.slider('Tick width', 1, 8, nv.rulerTickWidth, (v) => {
    nv.rulerTickWidth = v
  })
  ui.slider('Tick length', 0, 20, nv.rulerTickLength, (v) => {
    nv.rulerTickLength = v
  })
  ui.slider('Tick gap', 0, 60, nv.rulerTickGap, (v) => {
    nv.rulerTickGap = v
  })
  return nv
}

export default demo
