import NiiVue from '../src/index.webgpu.ts'
import { isWebKit } from './displayControls.js'

const gl1 = document.getElementById('gl1')
const nv1 = new NiiVue({ isAntiAlias: !isWebKit })
await nv1.attachToCanvas(gl1)
await nv1.loadVolumes([{ url: '/volumes/mni152.nii.gz' }])
