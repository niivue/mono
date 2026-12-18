// The component gallery: one UIKit component at a time over a volume, with its
// module's source beside it. ?c= names the component.
import { demoSetup } from './demoSetup.js'

const modules = import.meta.glob('./components/*.js', { eager: true })
const sources = import.meta.glob('./components/*.js', {
  eager: true,
  query: '?raw',
  import: 'default',
})

// [module, label, hint]. UIKit has no tooltip API, so each hint (how to use
// it, and which combinations are valid) shows as text under the canvas.
const COMPONENTS = [
  ['button', 'Button', 'Click the button to step to the next view.'],
  ['toggle', 'Toggle', 'Click the toggle to show or hide the colorbar.'],
  [
    'slider',
    'Slider',
    'Drag or click the track to set gamma; arrow keys step it (Shift: by ten).',
  ],
  [
    'numberInput',
    'Number input',
    'Type a width and press Enter, or use the arrows, Up/Down or the wheel.',
  ],
  [
    'textInput',
    'Text input',
    'Click, type a colormap name (hot, winter) and press Enter.',
  ],
  [
    'textArea',
    'Text area',
    'Edit the colormap: and opacity: lines, then press Cmd/Ctrl+Enter.',
  ],
  [
    'colorControl',
    'Color control',
    'Drag a channel slider or click a swatch to set the crosshair color.',
  ],
  [
    'select',
    'Select',
    'Click to open, scroll the list, click a colormap; Esc closes.',
  ],
  ['segmented', 'Segmented', 'Click a segment to show that one view.'],
  [
    'menu',
    'Menu',
    'Click to open; pick a view (exclusive) or check Colorbar; Esc closes.',
  ],
  [
    'filePicker',
    'File picker',
    'Click to choose a volume file; leaving this page restores the MNI volume.',
  ],
  [
    'dialog',
    'Dialog',
    'Click Reset view, then Reset to recentre; Cancel or Esc keeps the view.',
  ],
  [
    'toolPalette',
    'Tool palette',
    'Pick Pen, Fill or Erase and a color or width; drag on a slice, or click inside a closed outline to fill it.',
  ],
  [
    'annotations',
    'Annotations',
    'Pick one mode: a tool draws (drag; spline clicks), Edit drags handles, Erase drags to cut.',
  ],
  [
    'textLabel',
    'Text label',
    'Drag the note to move it; click a slice to update its readout.',
  ],
  [
    'ruler',
    'Ruler',
    'Click a start point, move, click an end point; the length is in mm.',
  ],
  [
    'crosshair',
    'Crosshair',
    'Move the pointer over a slice; the cursor follows it.',
  ],
  [
    'pointLabel',
    'Point label',
    'Drag the 3D render to rotate; the callouts stay pinned.',
  ],
  ['rect', 'Rect', 'Move the pointer over a tile to outline it.'],
  ['line', 'Line', 'Click a slice to add a vertex to the polyline.'],
  ['text', 'Text', 'Move the pointer over a slice to read its voxel and mm.'],
  [
    'image',
    'Image',
    'Nothing to use: a histogram canvas drawn in the bottom left.',
  ],
  [
    'magnifier',
    'Magnifier',
    'Move the pointer to inspect; click to end the lens.',
  ],
]

const list = document.getElementById('list')
const code = document.getElementById('code')
const help = document.getElementById('help')
const { nv, font, say, setStatus } = await demoSetup()
let teardown = null
let switching = Promise.resolve()

// Serialized: a teardown may be async (filePicker reloads the volume).
const show = (id) => {
  switching = switching.then(() => swap(id)).catch(console.error)
}

async function swap(id) {
  const [, label, text] = COMPONENTS.find(([c]) => c === id)
  const path = `./components/${id}.js`
  // Cleared first, so a failed teardown is not retried on every switch.
  const previous = teardown
  teardown = null
  await previous?.()
  for (const a of list.children)
    a.toggleAttribute('aria-current', a.dataset.c === id)
  code.textContent = sources[path]
  help.textContent = text
  setStatus(label, 'ok')
  teardown = modules[path].mount({ nv, font, say })
  nv.drawScene()
}

for (const [id, label, hint] of COMPONENTS) {
  const url = new URL(location.href)
  url.searchParams.set('c', id)
  const a = Object.assign(document.createElement('a'), {
    textContent: label,
    href: url.href,
    title: hint,
  })
  a.dataset.c = id
  a.addEventListener('click', (e) => {
    e.preventDefault()
    history.pushState(null, '', url)
    show(id)
  })
  list.append(a)
}
addEventListener('popstate', () => show(currentId()))

function currentId() {
  const id = new URLSearchParams(location.search).get('c')
  return COMPONENTS.some(([c]) => c === id) ? id : COMPONENTS[0][0]
}
show(currentId())
