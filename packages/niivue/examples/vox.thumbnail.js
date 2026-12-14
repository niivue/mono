import NiiVue from '../src/index.ts'
import { bindCommonControls } from './displayControls.js'

const webgpuCheck = document.getElementById('webgpuCheck')

const nv1 = new NiiVue({
  thumbnail: '/volumes/thumbnail.png',
})
bindCommonControls(nv1, {
  backend: webgpuCheck,
  location: document.getElementById('location'),
  locationPrefix: '\u00a0\u00a0',
})
await nv1.attachToCanvas(document.getElementById('gl1'))
await nv1.loadVolumes([{ url: '/volumes/mpld_asl.nii.gz' }])

document.getElementById('toggleBtn').onclick = () => {
  nv1.isThumbnailVisible = !nv1.isThumbnailVisible
}
