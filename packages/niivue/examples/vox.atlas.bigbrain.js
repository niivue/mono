import { initAtlasDemo } from './vox.atlas.shared.js'

const legendCheck = document.getElementById('legendCheck')
const nearestCheck = document.getElementById('nearestCheck')

await initAtlasDemo({
  els: {
    aboutBtn: document.getElementById('aboutBtn'),
    colorBtn: document.getElementById('colorBtn'),
    colorbarCheck: document.getElementById('colorbarCheck'),
    darkCheck: document.getElementById('darkCheck'),
    gl1: document.getElementById('gl1'),
    legendCheck,
    location: document.getElementById('location'),
    nearestCheck,
    opacitySlider: document.getElementById('opacitySlider'),
    webgpuCheck: document.getElementById('webgpuCheck'),
  },
  volumes: [
    { url: '/volumes/bigbrain/ICBM2009asym.nii.gz' },
    { url: '/volumes/bigbrain/bigbrain.nii.gz' },
  ],
  colormapUrl: '/volumes/bigbrain/bigbrain.json',
  colormapName: 'bigbrain',
  aboutText:
    'BigBrain 3D human brain model (Amunts et al., 2013, Science, PMID: 23788795).',
})
legendCheck.onchange()
nearestCheck.onclick()
