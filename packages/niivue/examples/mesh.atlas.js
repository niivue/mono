import NiiVue from '../src/index.ts'
import { bindCommonControls, bindMeshShaders } from './displayControls.js'

const colorBtn = document.getElementById('colorBtn')
const cullCheck = document.getElementById('cullCheck')
const gl1 = document.getElementById('gl1')
const legendCheck = document.getElementById('legendCheck')
const shaderSelect = document.getElementById('shaderSelect')
const sliceType = document.getElementById('sliceType')
const webgpuCheck = document.getElementById('webgpuCheck')

legendCheck.onchange = async function () {
  await nv1.setMesh(0, { isLegendVisible: this.checked })
}

// Unticked, hidden regions show the mesh colour instead of vanishing.
cullCheck.onchange = async function () {
  await nv1.setMeshLayerProperty(0, 0, { isHiddenLabelCulled: this.checked })
}

// Click a legend colour box to hide/show that region, double-click to show only
// it; the name moves the crosshair.
const nv1 = new NiiVue({
  backgroundColor: [0, 0, 0, 1],
  isLegendToggleEnabled: true,
})
bindCommonControls(nv1, {
  backend: webgpuCheck,
  sliceType,
  backgroundColor: colorBtn,
})
await nv1.attachToCanvas(gl1)
bindMeshShaders(nv1, shaderSelect)
await nv1.loadMeshes([
  {
    url: '/meshes/atl-Anatom_space-MNI.mz3',
  },
])
sliceType.onchange()
legendCheck.onchange()
document.getElementById('aboutBtn').onclick = () => {
  window.alert(
    'A cerebellar atlas (atl-Anatom) painted on a surface mesh in MNI space. ' +
      'In the legend, click a colour box to hide or show a region, double-click ' +
      'to show only it, and click a name to move the crosshair there. Cull drops ' +
      'hidden regions; unticked, they show the mesh colour.',
  )
}
