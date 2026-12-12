import { initModulateDemo } from './vox.modulate.shared.js'

// AFNI detached images: given only the .HEAD URL, NiiVue finds the .BRIK(.gz)
// beside it. AFNI lacks NIfTI intent codes, so convert V1 vectors explicitly.
await initModulateDemo({
  volumes: [
    { url: '/volumes/afni/DT_FA+orig.HEAD', opacity: 1 },
    { url: '/volumes/afni/DT_V1+orig.HEAD', opacity: 1 },
  ],
  crosshairVox: [64, 60, 45],
  afterLoad: (nv1) => nv1.loadImgV1(1, false, true),
  els: {
    check: document.getElementById('check'),
    location: document.getElementById('location'),
    mode: document.getElementById('mode'),
    slide: document.getElementById('slide'),
    slideX: document.getElementById('slideX'),
    webgpuCheck: document.getElementById('webgpuCheck'),
  },
})
