import NiiVue from '../src/index.ts'
import { bindCommonControls, bindMeshShaders } from './displayControls.js'

const gl1 = document.getElementById('gl1')

const meshSelect = document.getElementById('meshSelect')
const saveBtn = document.getElementById('saveBtn')
const shaderSelect = document.getElementById('shaderSelect')
const sliceType = document.getElementById('sliceType')
const webgpuCheck = document.getElementById('webgpuCheck')

const parseNames = (input) => {
  if (!input || input === 'none') return []
  return input
    .split('+')
    .map((n) => n.trim())
    .filter(Boolean)
}
meshSelect.onchange = async () => {
  if (meshSelect.value === 'none') {
    await nv1.loadMeshes([])
    return
  }
  const names = parseNames(meshSelect.value)
  const meshList = names.map((n) => ({
    url: `/meshes/${n}.mz3`,
  }))
  await nv1.loadMeshes(meshList)
}
saveBtn.onclick = () => {
  nv1.saveMesh(0, `myMesh.mz3`)
}
const nv1 = new NiiVue({ backgroundColor: [0.5, 0.3, 0.7, 1] })
bindCommonControls(nv1, { backend: webgpuCheck, sliceType })
await nv1.attachToCanvas(gl1)
bindMeshShaders(nv1, shaderSelect, { target: 'all', initial: 'phong' })
// Menu and dropped meshes alike
nv1.addEventListener('meshLoaded', (e) => {
  nv1.setMesh(nv1.meshes.indexOf(e.detail.mesh), {
    shaderType: shaderSelect.value,
  })
})
meshSelect.onchange()
