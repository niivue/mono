// Display settings and common UI bindings shared by the example pages.

// WebKit (Safari, and every iOS browser) runs WebGPU about 4x slower with
// anti-aliasing on (#381), so it defaults off there and on elsewhere;
// ?aa=on|off overrides.
export const isWebKit =
  /AppleWebKit/.test(navigator.userAgent) &&
  !/Chrome|Chromium|Edg\//.test(navigator.userAgent) // iOS Edge (EdgiOS) is WebKit
const aaParam = new URLSearchParams(location.search).get('aa')
export const isAntiAlias = aaParam ? aaParam === 'on' : !isWebKit

// WebGPU unless ?backend=webgl2.
export function backendFromUrl() {
  const raw = new URLSearchParams(window.location.search).get('backend')
  return raw === 'webgl2' ? 'webgl2' : 'webgpu'
}

// The Retina control (native device pixels vs CSS pixels) only matters on a
// high-DPI display. A media query matches one ratio, so it is re-registered
// after each change: the window moved to another display, or the browser zoomed.
export function watchRetina(control, onChange = () => {}) {
  control.hidden = window.devicePixelRatio <= 1
  matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`).addEventListener(
    'change',
    () => {
      watchRetina(control, onChange)
      onChange()
    },
    { once: true },
  )
}

export const CLIP_PLANE_PRESETS = [
  [[2.0, 180, 20]],
  [[0.1, 180, 20]],
  [
    [0.1, 180, 20],
    [0.1, 0, -20],
  ],
  [
    [0.0, 90, 0],
    [0.0, 0, -20],
    [0.1, 0, -90],
  ],
  [
    [0.3, 270, 0],
    [0.3, 90, 0],
    [0.0, 180, 0],
    [0.1, 0, 0],
  ],
  [
    [0.4, 270, 0],
    [0.4, 90, 0],
    [0.4, 180, 0],
    [0.2, 0, 0],
    [0.1, 0, -90],
  ],
  [
    [0.4, 270, 0],
    [-0.1, 90, 0],
    [0.4, 180, 0],
    [0.2, 0, 0],
    [0.1, 0, -90],
    [0.3, 0, 90],
  ],
]

function bindClipPresets(nv, selectEl, presets = CLIP_PLANE_PRESETS) {
  selectEl.onchange = () => {
    const index = parseInt(selectEl.value, 10)
    nv.setClipPlanes(presets[index] ?? presets[0])
    // While a plane shows, gestures on the render move it.
    nv.renderDragMode = index ? 'clipPlane' : 'match'
  }
}

const CLIP_ALPHAS = [0.0, 0.3, -0.2]

function bindClipPlaneColor(nv, selectEl, alphas = CLIP_ALPHAS) {
  selectEl.onchange = () => {
    const clr = nv.clipPlaneColor
    const alpha = alphas[selectEl.selectedIndex]
    if (alpha !== undefined) clr[3] = alpha
    nv.clipPlaneColor = clr
  }
}

export function bindBackgroundColor(viewers, inputEl) {
  inputEl.oninput = () => {
    const hex = inputEl.value
    const r = parseInt(hex.slice(1, 3), 16) / 255
    const g = parseInt(hex.slice(3, 5), 16) / 255
    const b = parseInt(hex.slice(5, 7), 16) / 255
    for (const nv of viewers) nv.backgroundColor = [r, g, b, 1.0]
  }
}

function bindBackendToggle(nv, checkEl) {
  checkEl.onchange = async () => {
    await nv.reinitializeView({
      backend: checkEl.checked ? 'webgpu' : 'webgl2',
    })
    checkEl.checked = nv.backend === 'webgpu'
  }
}

function bindSliceType(nv, selectEl) {
  selectEl.onchange = () => {
    nv.sliceType = parseInt(selectEl.value, 10)
  }
}

export function bindLocation(nv, statusEl, prefix = '') {
  nv.addEventListener('locationChange', (e) => {
    statusEl.textContent = prefix + e.detail.string
  })
}

/**
 * Load the selected volume now and on each change. The menu is disabled while
 * a load runs, as feedback for slow remote volumes, and a failed load restores
 * the previous choice.
 * @param {HTMLSelectElement} selectEl
 * @param {(value: string) => Promise<unknown>} load
 */
export async function bindVolumeSelect(selectEl, load) {
  let loaded = selectEl.value
  const change = async () => {
    selectEl.disabled = true
    try {
      await load(selectEl.value)
      loaded = selectEl.value
    } catch (err) {
      selectEl.value = loaded
      console.error(err)
    } finally {
      selectEl.disabled = false
    }
  }
  selectEl.onchange = change
  await change()
}

/**
 * @param {any} nv
 * @param {HTMLSelectElement} selectEl
 * @param {{ target?: 'last' | 'all' | number | ((shader: string) => void) | null, initial?: string }} [opts]
 */
export function bindMeshShaders(
  nv,
  selectEl,
  { target = 'last', initial } = {},
) {
  for (const shader of nv.meshShaders) {
    const option = document.createElement('option')
    option.value = shader
    option.textContent = shader.charAt(0).toUpperCase() + shader.slice(1)
    selectEl.appendChild(option)
  }
  if (initial !== undefined) selectEl.value = initial
  if (target === null) return
  selectEl.onchange = () => {
    if (typeof target === 'function') {
      target(selectEl.value)
      return
    }
    const meshes = nv.meshes
    if (meshes.length === 0) return
    if (target === 'all') {
      for (let i = 0; i < meshes.length; i++) {
        nv.setMesh(i, { shaderType: selectEl.value })
      }
    } else if (typeof target === 'number') {
      nv.setMesh(target, { shaderType: selectEl.value })
    } else {
      nv.setMesh(meshes.length - 1, { shaderType: selectEl.value })
    }
  }
}

export function bindCommonControls(nv, els) {
  if (els.backend) bindBackendToggle(nv, els.backend)
  if (els.location) bindLocation(nv, els.location, els.locationPrefix ?? '')
  if (els.sliceType) bindSliceType(nv, els.sliceType)
  if (els.backgroundColor) bindBackgroundColor([nv], els.backgroundColor)
  if (els.clipPresets) bindClipPresets(nv, els.clipPresets, els.clipPresetList)
  if (els.clipColor) bindClipPlaneColor(nv, els.clipColor, els.clipAlphas)
}
