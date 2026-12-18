// Gradient opacity and silhouette enhancement -- the two background-volume alpha
// modulations that read the PRECOMPUTED gradient texture (the same texture the
// matcap illumination lights from, not the in-shader layer gradient that
// vox.blobgrad.js compares).
//
// Both live in the background fine pass of wgpu/render.wgsl and
// gl/renderShader.ts, applied to the per-sample alpha after the opacity
// correction:
//
//   volumeGradientOpacity  a *= magnitude ^ (gradientOpacity * 8)
//   volumeSilhouette       a *= (1 - |dot(normal, rayDir)|) ^ silhouette
//                          and a = 0 where |dot| > 1 - silhouette
//
// magnitude is the gradient texture's alpha channel, normal its RGB decoded from
// [0,1] back to [-1,1]. Gradient opacity suppresses homogeneous interior and
// keeps edges, so the volume reads as a set of surfaces rather than a fog.
// Silhouette then fades material whose normal faces the camera, leaving the rim
// where the surface turns away -- the Fresnel term of a classic non-photorealistic
// volume render.
//
// The old niivue does this with a 192-entry LUT, lut[i] = pow(i/191, amount*8),
// indexed by int(magnitude*192). That table IS pow() sampled at 192 points, so
// this port evaluates it analytically instead: no buffer to upload, no 192-step
// quantisation, and 0 is a no-op by construction (pow(m, 0) == 1). Both shaders
// still branch on > 0 so the untouched default costs nothing.
//
// Upstream demo: demos/features/gradient.opacity.html (mni152, clip plane
// [0.35, 290, 0]). Defaults here favour contrast: gradient opacity 0.3,
// silhouette 0.6, illumination 0.3. The setters clamp to [0,1].
//
// BACKEND PARITY NOTE. Both backends build the gradient texture with the SAME
// estimator, so the two produce the same image -- verified bit-for-bit by
// e2e/gradient-parity.spec.ts, which runs both passes over one volume and diffs
// the readbacks. Three fixes got them there, and all three were found by
// measuring rather than by reading the code.
//
// 1. Only WebGPU had ever stored a magnitude at all -- the GL pass wrote a
//    constant 1.0 in alpha, which made gradient opacity a silent no-op there.
//    Both now write one, and it is LOGARITHMIC in the squared gradient. A
//    LINEAR magnitude sits near zero through most of a volume, so pow(m, 5.6)
//    at gradient opacity 0.7 drives the whole render to black -- measured,
//    mean luminance 29 to under 1.
// 2. The two backends differentiated DIFFERENT CHANNELS: WebGL2 the
//    colormapped alpha, WebGPU the red. That is not a tuning difference. On the
//    `hot` LUT red saturates at 37% of the intensity range and is flat above
//    it, so WebGPU returned zero gradient -- no lighting, no silhouette, no
//    gradient opacity -- across the top 63% of the data; on `gray` the two
//    disagreed by a factor of 2 (red ramps to 255, alpha to 128). Alpha is
//    monotonic in intensity for every LUT, so both now read alpha.
// 3. WebGPU blurred the ENCODED texture, averaging already-normalized normals
//    and already-log-compressed magnitudes, which biased the magnitude field
//    rather than smoothing it. Both backends now run the old package's
//    two-pass estimator -- an 8-corner box blur of alpha, then an 8-corner
//    Sobel of the blur -- with the blur BEFORE the encoding.
//
// The shared constants live in src/view/NVGradient.ts; sobel.wgsl takes them as
// pipeline-overridable constants and gl/gradient.ts interpolates the same
// values into its GLSL, so the two encodings cannot drift. Switch Backend (or
// ?backend=webgl2) to compare.
//
// GRID AND EXPLODE. Grid None is the single-texture path: one volume texture,
// one gradient texture. A grid forces the volume into bricks, each with its own
// gradient texture that the ray-march walks as a separate cube: a second,
// structurally different implementation of the same three features. Explode
// then pulls the bricks apart (a render-time offset, not a data change), so the
// interior these features act on is visible without a clip plane's flat
// artificial face.
//
// The halo is the load-bearing detail. A brick boundary is not an edge in the
// data, but an estimator that sees one brick would clamp at its last voxel and
// report a large gradient: every cut face would light up and rim. So each
// brick's gradient is built over a 3-voxel halo of its neighbours and never
// sees the cut (pass halo: [0, 0, 0] to setVolumeChunkGrid to watch it fail).
// The chunked path also skips the gradient build while illumination, gradient
// opacity and silhouette are all 0 and fills it in on the next frame after one
// moves: drag all three to 0 and back, and the image must return unchanged.

import { cortex, shiny } from '../src/assets/matcaps'
import NiiVue from '../src/index.ts'
import { SHOW_RENDER } from '../src/NVConstants.ts'
import { applyChunkExplode } from './chunkExplodeControls.js'
import {
  backendFromUrl,
  bindCommonControls,
  bindVolumeSelect,
  isWebKit,
} from './displayControls.js'
import { bindGradOpacityControls } from './gradOpacityControls.js'

const backend = document.getElementById('backend')
const clipCheck = document.getElementById('clipCheck')
const explode = document.getElementById('explode')
const explodeVal = document.getElementById('explodeVal')
const gl1 = document.getElementById('gl1')
const gradSlider = document.getElementById('gradSlider')
const gridSelect = document.getElementById('gridSelect')
const matcapSelect = document.getElementById('matcapSelect')
const opacitySlider = document.getElementById('opacitySlider')
const silhouetteSlider = document.getElementById('silhouetteSlider')
const volumeSelect = document.getElementById('volumeSelect')

// mni152 and the chris_* volumes are MR (chris_t1 a whole head). The
// cryosection (visiblehuman) and the CTs are the interesting silhouette
// cases: their air/tissue and tissue/bone steps are much sharper than MR's.
const VOLUMES = {
  mni152: { url: '/volumes/mni152.nii.gz' },
  chris_t1: { url: '/volumes/chris_t1.nii.gz' },
  torso: { url: '/volumes/torso.nii.gz' },
  ct_abdo: { url: 'https://data.niivue.com/CT_Abdo.nii.gz' },
  ct_electrodes: { url: 'https://data.niivue.com/CT_Electrodes.nii.gz' },
  ct_philips: { url: 'https://data.niivue.com/CT_Philips.nii.gz' },
  iguana: { url: 'https://data.niivue.com/Iguana.nii.gz' },
  chris_t2: { url: 'https://data.niivue.com/chris_t2.nii.gz' },
  chris_mra: { url: 'https://data.niivue.com/chris_MRA.nii.gz' },
  visiblehuman: { url: 'https://data.niivue.com/visiblehuman.nii.gz' },
}

function applyExplode() {
  if (explode.disabled) explodeVal.textContent = 'off'
  else applyChunkExplode(nv1, explode, explodeVal)
  nv1.drawScene()
}

// Grid 0 returns a tiled volume to one texture (and clears any explode); an
// untiled one needs no reload.
async function applyGrid() {
  const n = parseInt(gridSelect.value, 10)
  explode.disabled = n === 0
  // Before the first load: that load applies the grid.
  if (!nv1.volumes[0]) return
  if (n || nv1.volumes[0].chunkPlan)
    await nv1.setVolumeChunkGrid(0, n ? [n, n, n] : null)
  applyExplode()
}

// ?grid=3 opens tiled (the retired vox.gradopacity.explode.html redirects here).
gridSelect.value = new URLSearchParams(location.search).get('grid') ?? '0'
if (!gridSelect.value) gridSelect.value = '0' // not an option
const initialBackend = backendFromUrl()
backend.value = initialBackend

const nv1 = new NiiVue({
  backend: initialBackend,
  isAntiAlias: !isWebKit,
  matcaps: { Cortex: cortex, Shiny: shiny },
  showRender: SHOW_RENDER.ALWAYS,
})
bindCommonControls(nv1, {
  backgroundColor: document.getElementById('colorBtn'),
  location: document.getElementById('location'),
  locationPrefix: '\u00a0\u00a0',
})
await nv1.attachToCanvas(gl1)
// The menu shows the backend in use: WebGPU init can fall back to WebGL2.
backend.value = nv1.backend

const applyGradControls = bindGradOpacityControls(nv1, {
  opacitySlider,
  silhouetteSlider,
  gradSlider,
  matcapSelect,
  clipCheck,
})
explode.oninput = applyExplode
gridSelect.onchange = applyGrid
backend.onchange = async function () {
  await nv1.reinitializeView({ backend: this.value })
  backend.value = nv1.backend
  // Grid, explode and gradient settings live in the model: the rebuilt view
  // re-tiles from its chunkPlan.
  nv1.drawScene()
}

nv1.sliceType = 4
await bindVolumeSelect(volumeSelect, async (v) => {
  await nv1.loadVolumes([VOLUMES[v]])
  // A new volume carries no chunkPlan: re-tile and re-apply the offset. The
  // volume is loaded by now, so a re-tile failure must not revert the menu.
  await applyGrid().catch(console.error)
})
await nv1.loadMatcap(matcapSelect.value)
applyGradControls()
// Explicit: assigning a property the value it already holds is a no-op, so the
// first frame can otherwise land before the volume is uploaded.
nv1.drawScene()

window.nv1 = nv1
