import NiiVue, {
  measureAnnotation,
  type RulerLabelStyle,
  SLICE_TYPE,
} from '@niivue/niivue'
import type { Demo } from './types'

// Community MSDF fonts from github.com/niivue/fonts (served with CORS).
const FONTS = 'https://raw.githubusercontent.com/niivue/fonts/main/fonts/'

const demo: Demo = async (canvas, { ui, asset }) => {
  const nv = new NiiVue({
    sliceType: SLICE_TYPE.AXIAL,
    isColorbarVisible: true,
    isRulerVisible: true, // the scale bar
    fontColor: [1, 1, 1, 1],
    // Their 0 defaults mean "follow the UI font" and "match the line"; real
    // sizes let the sliders start at what is drawn.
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

  ui.select(
    'Font',
    ['Ubuntu', 'UbuntuBold', 'Roboto-Regular', 'Garamond', 'GaramondBold'],
    'Ubuntu',
    async (name) => {
      await nv.setFontFromUrl({
        atlas: `${FONTS}${name}.png`,
        metrics: `${FONTS}${name}.json`,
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
