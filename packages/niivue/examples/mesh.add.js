import NiiVue from '../src/index.ts'
import { bindCommonControls } from './displayControls.js'

const addBtn = document.getElementById('addBtn')
const addedSelect = document.getElementById('addedSelect')
const clearBtn = document.getElementById('clearBtn')
const colorBtn = document.getElementById('colorBtn')
const gl1 = document.getElementById('gl1')
const meshSelect = document.getElementById('meshSelect')
const opacitySlide = document.getElementById('opacitySlide')
const removeBtn = document.getElementById('removeBtn')
const status = document.getElementById('status')
const webgpuCheck = document.getElementById('webgpuCheck')

// The mesh each menu entry stands for, as addMesh returned it. Names repeat
// and indices shift when a mesh is removed; the object stays the same.
const added = new Map()
let count = 0

const selected = () => added.get(addedSelect.value)
const selectedIndex = () => nv1.meshes.indexOf(selected())

function showSelected() {
  const mesh = selected()
  for (const el of [addedSelect, colorBtn, opacitySlide, removeBtn])
    el.disabled = !mesh
  if (!mesh) return
  // A mesh with its own vertex colors does not use `color`.
  colorBtn.disabled = !!mesh.perVertexColors
  opacitySlide.value = mesh.opacity
  colorBtn.value = `#${Array.from(mesh.color)
    .slice(0, 3)
    .map((c) =>
      Math.round(c * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`
}

async function add(name, options = {}) {
  const label = `${++count}: ${name}`
  const mesh = await nv1.addMesh({ url: `/meshes/${name}.mz3`, ...options })
  // Null, or already gone, when Clear was pressed during the load.
  if (!nv1.meshes.includes(mesh)) {
    status.textContent = `${label} was dropped`
    return
  }
  added.set(label, mesh)
  addedSelect.add(new Option(label, label, true, true))
  status.textContent = `${label} added with ${mesh.positions.length / 3} vertices`
  showSelected()
}

addBtn.onclick = () => add(meshSelect.value)
addedSelect.onchange = showSelected
opacitySlide.oninput = () =>
  nv1.setMesh(selectedIndex(), { opacity: Number(opacitySlide.value) })
colorBtn.oninput = () => {
  const [r, g, b] = [1, 3, 5].map(
    (i) => parseInt(colorBtn.value.slice(i, i + 2), 16) / 255,
  )
  nv1.setMesh(selectedIndex(), { color: [r, g, b, 1] })
}
removeBtn.onclick = async () => {
  const label = addedSelect.value
  const index = selectedIndex()
  added.delete(label)
  addedSelect.remove(addedSelect.selectedIndex)
  showSelected()
  await nv1.removeMesh(index)
  status.textContent = `${label} removed`
}
clearBtn.onclick = async () => {
  added.clear()
  addedSelect.length = 0
  showSelected()
  await nv1.loadMeshes([])
}

const nv1 = new NiiVue({
  backgroundColor: [0.2, 0.2, 0.25, 1],
  is3DCrosshairVisible: false,
  isLegendVisible: false,
  isDragDropEnabled: false, // the menu lists only meshes added here
  meshXRay: 0.3,
})
bindCommonControls(nv1, { backend: webgpuCheck })
showSelected()
await nv1.attachToCanvas(gl1)
nv1.sliceType = 4
// Loaded at the same time: each call still gets its own mesh.
await Promise.all([
  add('BrainMesh_ICBM152.lh', { color: [1, 0.7, 0.6, 1], opacity: 0.3 }),
  add('CIT168'),
])
