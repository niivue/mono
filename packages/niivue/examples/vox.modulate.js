import { initModulateDemo } from './vox.modulate.shared.js'

await initModulateDemo({
  volumes: [
    { url: '/volumes/FA.nii.gz', opacity: 1 },
    { url: '/volumes/V1.nii.gz', opacity: 1 },
  ],
  crosshairVox: [41, 46, 28],
  els: {
    check: document.getElementById('check'),
    location: document.getElementById('location'),
    mode: document.getElementById('mode'),
    slide: document.getElementById('slide'),
    slideX: document.getElementById('slideX'),
    webgpuCheck: document.getElementById('webgpuCheck'),
  },
})
