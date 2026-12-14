// Page boilerplate for the demo pages: the backend from ?backend=, a NiiVue on
// #gl (opts override its defaults) with the MNI volume, and the shared font.
// Component modules never import this: each takes { nv, font, say } and
// stands alone.
import { urlParamSelect } from '@niivue/demo-kit/ui'
import NiiVue, { SLICE_TYPE } from '@niivue/niivue'
import { sharedDefaultFont } from '@niivue/uikit'
import { setStatus } from './statusBar.js'

export async function demoSetup(opts = {}) {
  const params = new URLSearchParams(location.search)
  const backend = params.get('backend') === 'webgpu' ? 'webgpu' : 'webgl2'
  const backendSelect = document.getElementById('backendSelect')
  // Wired before anything loads, so the menu works even if loading fails.
  urlParamSelect(backendSelect, 'backend', backend)
  const nv = new NiiVue({
    backend,
    backgroundColor: [0.05, 0.05, 0.08, 1],
    sliceType: SLICE_TYPE.MULTIPLANAR,
    isColorbarVisible: false,
    ...opts,
  })
  await nv.attachToCanvas(document.getElementById('gl'))
  backendSelect.value = nv.backend
  await nv.loadVolumes([{ url: '/volumes/mni152.nii.gz', colormap: 'gray' }])
  const font = await sharedDefaultFont()
  return { nv, font, say: (msg) => setStatus(msg), setStatus }
}
