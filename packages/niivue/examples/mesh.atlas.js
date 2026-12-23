import NiiVue from '../src/index.ts'
import { bindCommonControls, bindMeshShaders } from './displayControls.js'

const atlasSelect = document.getElementById('atlasSelect')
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

// Unticked, hidden regions show the mesh colour instead of vanishing. The
// label layer is the last: fsaverage has its sulcal depth first.
cullCheck.onchange = async function () {
  await nv1.setMeshLayerProperty(0, nv1.meshes[0].layers.length - 1, {
    isHiddenLabelCulled: this.checked,
  })
}

// fsaverage's inflated surface over its sulcal depth, with a label layer:
// FreeSurfer's ex vivo labels bound into one layer like mris_label2annot, or
// an annot. URLs stay in script: the Pages build rewrites /meshes/ only there.
const FSAVERAGE = 'https://data.niivue.com/fsaverage/'
const fsaverage = (labelUrl) => ({
  url: `${FSAVERAGE}surf/lh.inflated`,
  layers: [
    {
      url: `${FSAVERAGE}surf/lh.sulc`,
      colormap: 'gray',
      // Sulcal depth reads 0..1; a wider window keeps it a soft backdrop.
      calMin: -0.3,
      calMax: 1.2,
      opacity: 1,
      isColorbarVisible: false,
    },
    { url: labelUrl, opacity: 0.8 },
  ],
})
const atlases = {
  cerebellum: { url: '/meshes/atl-Anatom_space-MNI.mz3' },
  labels: fsaverage(
    ['V1', 'V2', 'MT', 'BA44', 'BA45', 'BA4a', 'BA3b'].map(
      (area) => `${FSAVERAGE}label/lh.${area}_exvivo.thresh.label`,
    ),
  ),
  annot: fsaverage('/meshes/fs/boggle.lh.annot'),
  // One label with values (V1's ex vivo probability) is a statistical map.
  probability: fsaverage(`${FSAVERAGE}label/lh.V1_exvivo.label`),
}
atlasSelect.onchange = async () => {
  atlasSelect.disabled = true
  // No mesh to cull until the load ends; stays off if it fails.
  cullCheck.disabled = true
  try {
    const atlas = atlases[atlasSelect.value]
    await nv1.loadMeshes([atlas])
    // A .label layer defaults to showing the mesh beneath hidden labels; a
    // statistical map has no labels to cull.
    const layer = nv1.meshes[0].layers.at(-1)
    cullCheck.checked = layer.isHiddenLabelCulled !== false
    cullCheck.disabled = !layer.colormapLabel
    nv1.isColorbarVisible = !layer.colormapLabel
    if (atlas.layers) {
      // Left hemisphere: lateral view, or medial for V1 (calcarine sulcus).
      nv1.azimuth = atlasSelect.value === 'probability' ? 270 : 90
      nv1.elevation = 0
    }
    // A load resets the shader, and a menu change mid-load finds no mesh.
    shaderSelect.onchange()
    legendCheck.onchange()
  } catch (error) {
    // The previous mesh is already gone; clear the menu so the same atlas can
    // be picked again to retry.
    console.error(error)
    atlasSelect.selectedIndex = -1
  } finally {
    atlasSelect.disabled = false
  }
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
await atlasSelect.onchange()
sliceType.onchange()
document.getElementById('aboutBtn').onclick = () => {
  window.alert(
    'A cerebellar atlas (atl-Anatom) painted on a surface mesh in MNI space, or ' +
      'on the fsaverage inflated surface, FreeSurfer .label files (ex vivo ' +
      'Brodmann areas, Fischl et al. 2008) bound into one label layer, an annot ' +
      "parcellation, or one label's per-vertex values (V1's probability) as a " +
      'statistical map. ' +
      'In the legend, click a colour box to hide or show a region, double-click ' +
      'to show only it, and click a name to move the crosshair there. Cull drops ' +
      'hidden regions; unticked, they show the mesh colour.',
  )
}
