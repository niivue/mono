import { initAtlasDemo } from './vox.atlas.shared.js'

const colorbarCheck = document.getElementById('colorbarCheck')
const legendToggleCheck = document.getElementById('legendToggleCheck')
const opacitySlider2 = document.getElementById('opacitySlider2')
const outlineSlider = document.getElementById('outlineSlider')

const nv1 = await initAtlasDemo({
  els: {
    aboutBtn: document.getElementById('aboutBtn'),
    colorBtn: document.getElementById('colorBtn'),
    colorbarCheck,
    darkCheck: document.getElementById('darkCheck'),
    gl1: document.getElementById('gl1'),
    legendCheck: document.getElementById('legendCheck'),
    location: document.getElementById('location'),
    nearestCheck: document.getElementById('nearestCheck'),
    opacitySlider: document.getElementById('opacitySlider'),
    webgpuCheck: document.getElementById('webgpuCheck'),
  },
  volumes: [
    {
      url: '/volumes/mni152.nii.gz',
      calMin: 30,
      calMax: 80,
      isColorbarVisible: false,
    },
    { url: '/volumes/aal.nii.gz' },
    {
      url: '/volumes/spmMotor.nii.gz',
      colormap: 'hot',
      calMin: 3,
      calMax: 8,
    },
  ],
  colormapUrl: '/volumes/aal.json',
  colormapName: 'aal',
  aboutText: 'The Automated Anatomical Labeling atlas PMID: 11771995.',
})

// Opacity 0 also drops the stat colorbar (collectColorbars skips undrawn volumes).
opacitySlider2.oninput = function () {
  nv1.setVolume(2, { opacity: this.value * 0.01 })
}
legendToggleCheck.onchange = function () {
  nv1.isLegendToggleEnabled = this.checked
}
outlineSlider.oninput = function () {
  nv1.setAtlasOutline(parseInt(this.value, 10), 1)
}
colorbarCheck.onclick()
opacitySlider2.oninput()
