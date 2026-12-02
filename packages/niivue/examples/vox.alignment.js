import NiiVue from '../src/index.ts'

const aboutBtn = document.getElementById('aboutBtn')
const alignSelect = document.getElementById('alignSelect')
const brushSlide = document.getElementById('brushSlide')
const compassSlide = document.getElementById('compassSlide')
const darkCheck = document.getElementById('darkCheck')
const dragMode = document.getElementById('dragMode')
const flipBtn = document.getElementById('flipBtn')
const followCheck = document.getElementById('followCheck')
const gl1 = document.getElementById('gl1')
const imageSelect = document.getElementById('imageSelect')
const location = document.getElementById('location')
const radioCheck = document.getElementById('radioCheck')
const rotBtn = document.getElementById('rotBtn')
const sliceType = document.getElementById('sliceType')
const toolSelect = document.getElementById('toolSelect')
const webgpuCheck = document.getElementById('webgpuCheck')

// A white background shows where each slice ends
const nv1 = new NiiVue({ backgroundColor: [1, 1, 1, 1] })
window.nv1 = nv1
// As OHIF: drag any shape's handles without selecting it first.
nv1.annotationIsHandleGrab = true
nv1.addEventListener('locationChange', (e) => {
  location.textContent = e.detail.string
})

alignSelect.onchange = () => {
  nv1.sliceAlignment = alignSelect.value
}
sliceType.onchange = () => {
  nv1.sliceType = parseInt(sliceType.value, 10)
}
dragMode.onchange = () => {
  nv1.primaryDragMode = parseInt(dragMode.value, 10)
}
// The box tools are built on the world axes, so NiiVue refuses new ones on
// image-aligned slices. Existing shapes can still be selected and edited.
toolSelect.onchange = () => {
  nv1.annotationIsEnabled = toolSelect.value !== ''
  if (toolSelect.value) nv1.annotationTool = toolSelect.value
}
brushSlide.oninput = () => {
  nv1.annotationBrushRadius = Number(brushSlide.value)
}
followCheck.onchange = () => {
  nv1.isPanFollowingCrosshair = followCheck.checked
}
compassSlide.oninput = () => {
  nv1.sliceCompassSize = Number(compassSlide.value)
}
radioCheck.onchange = () => {
  nv1.isRadiological = radioCheck.checked
}
rotBtn.onclick = () => nv1.rotate2D(1)
flipBtn.onclick = () => nv1.flip2D('horizontal')
darkCheck.onchange = () => {
  nv1.backgroundColor = darkCheck.checked ? [0, 0, 0, 1] : [1, 1, 1, 1]
}
webgpuCheck.onchange = async () => {
  const backend = webgpuCheck.checked ? 'webgpu' : 'webgl2'
  await nv1.reinitializeView({ backend })
  webgpuCheck.checked = nv1.backend === 'webgpu'
}
aboutBtn.onclick = () => {
  window.alert(
    'World looks along the world axes, so the slices of an oblique scan look ' +
      "turned. Image lines them up with the scan's voxel grid, so slices and " +
      'voxels are rectangles. For the sheared CT this straightens the sagittal ' +
      'slices: angles and diagonal distances there are not true on screen, but ' +
      'saved measurements still are. Slices stay in place while you scroll. ' +
      'The crosshair follows the world axes and is faint behind a tilted ' +
      'slice, as are the compasses, whose rings lie in the world planes. The ' +
      'letter facing you is the side a slice is seen from. ' +
      'Drop a NIfTI file here to try your own scan.',
  )
}

async function loadImage() {
  await nv1.removeAllMeshes()
  if (imageSelect.value === 'oblique') {
    await nv1.loadVolumes([{ url: '/volumes/fs/T1_oblique.nii.gz' }])
    await nv1.loadMeshes([
      {
        url: '/meshes/fs/T1_oblique.lh.mid.mz3',
        color: [1, 0.6, 0, 1],
        shaderType: 'crosscut2',
      },
    ])
  } else if (imageSelect.value === 'shear') {
    await nv1.loadVolumes([{ url: '/volumes/shear.nii.gz' }])
  } else {
    await nv1.loadVolumes([{ url: '/volumes/mni152.nii.gz' }])
  }
}
// One load at a time, so a slower one cannot replace a newer choice
imageSelect.onchange = async () => {
  imageSelect.disabled = true
  try {
    await loadImage()
  } finally {
    imageSelect.disabled = false
  }
}

await nv1.attachToCanvas(gl1)
webgpuCheck.checked = nv1.backend === 'webgpu'
alignSelect.onchange()
sliceType.onchange()
brushSlide.oninput()
compassSlide.oninput()
await imageSelect.onchange()
