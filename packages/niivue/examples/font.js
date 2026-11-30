import { ubuntu } from '../src/assets/fonts/index.ts'
import NiiVue from '../src/index.ts'
import { SLICE_TYPE } from '../src/NVConstants.ts'

const fontSelect = document.getElementById('fontSelect')
const gl1 = document.getElementById('gl1')

const fontSlide = document.getElementById('fontSlide')
const webgpuCheck = document.getElementById('webgpuCheck')

// Initial slider value (10) should map to the default fontScale (0.4).
const SLIDER_TO_FONT_SCALE = 0.04
const SAMPLE = 'Sphinx of black quartz, judge my vow'
// Only the bundled Ubuntu has µ μ ± °; others skip them. ¹ is a small digit.
const UBUNTU_SAMPLE = `${SAMPLE}\n5 µm 5 μm ±1° mm¹ mm² mm³`
const nv1 = new NiiVue({ placeholderText: UBUNTU_SAMPLE })
nv1.sliceType = SLICE_TYPE.AXIAL
nv1.is3DCrosshairVisible = false
await nv1.attachToCanvas(gl1)
webgpuCheck.onclick = function () {
  nv1.reinitializeView({ backend: this.checked ? 'webgpu' : 'webgl2' })
}
async function fetchManifest(baseUrl) {
  const resp = await fetch(`${baseUrl}manifest.json`)
  if (!resp.ok)
    throw new Error(
      `Failed to fetch ${baseUrl}manifest.json: ${resp.status} ${resp.statusText}`,
    )
  return resp.json()
}
function populateSelect(selectEl, items) {
  for (const item of items) {
    const opt = document.createElement('option')
    opt.textContent = item
    selectEl.appendChild(opt)
  }
}
const FONT_BASE = 'https://raw.githubusercontent.com/niivue/fonts/main/fonts/'
// The bundled font comes first, in place of the manifest's older Ubuntu.
populateSelect(fontSelect, ['Ubuntu'])
try {
  const names = await fetchManifest(FONT_BASE)
  const others = names.filter((name) => name !== 'Ubuntu')
  populateSelect(fontSelect, others)
} catch (err) {
  console.error('Could not load font manifest:', err)
  populateSelect(fontSelect, ['(failed to load font list)'])
  fontSelect.options[1].disabled = true
}
fontSelect.onchange = async () => {
  if (fontSelect.value === 'Ubuntu') {
    nv1.placeholderText = UBUNTU_SAMPLE
    return nv1.setFont(ubuntu)
  }
  // Poem is the only CJK-capable font in the remote manifest; pair
  // it with CJK sample text to exercise the Unicode glyph path.
  if (fontSelect.value === 'Poem') {
    nv1.placeholderText = `麻雀虽小`
  } else {
    nv1.placeholderText = SAMPLE
  }
  // URL-encode the font name so any future manifest entries with
  // spaces or non-ASCII characters resolve cleanly.
  const base = FONT_BASE + encodeURIComponent(fontSelect.value)
  fontSelect.disabled = true // so a slow download cannot replace a later choice
  await nv1
    .setFontFromUrl({ atlas: `${base}.png`, metrics: `${base}.json` })
    .finally(() => {
      fontSelect.disabled = false
    })
}
fontSlide.oninput = function () {
  nv1.fontScale = Number(this.value) * SLIDER_TO_FONT_SCALE
}
