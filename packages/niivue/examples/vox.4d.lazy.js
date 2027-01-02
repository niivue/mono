import NiiVue from '../src/index.ts'

const frame = document.getElementById('frame')
const loadBtn = document.getElementById('loadBtn')
const locationText = document.getElementById('location')
const statusText = document.getElementById('status')
const urlIndexInput = document.getElementById('urlIndex')
const urlInput = document.getElementById('url')

// THINGS-fMRI (CC0), https://openneuro.org/datasets/ds004192: 308 volumes, 272 MB
const SAMPLE =
  'https://s3.amazonaws.com/openneuro.org/ds004192/sub-01/ses-localizer1/func/sub-01_ses-localizer1_task-pRF_run-02_bold.nii.gz'
const params = new URLSearchParams(location.search)
urlInput.value = params.get('url') ?? SAMPLE
urlIndexInput.value = params.get('index') ?? ''

const nv1 = new NiiVue({ backgroundColor: [0.1, 0.1, 0.1, 1] })
nv1.addEventListener('locationChange', (e) => {
  locationText.textContent = e.detail.string
})
await nv1.attachToCanvas(document.getElementById('gl1'))

async function timed(action) {
  const start = performance.now()
  statusText.textContent = 'Loading...'
  try {
    await action()
    const source = nv1.volumes[0]?.frameSource
    const ms = Math.round(performance.now() - start)
    statusText.textContent = source
      ? `${source.frame + 1} of ${source.count} in ${ms} ms`
      : `Loaded whole in ${ms} ms`
  } catch (error) {
    statusText.textContent = error.message
  }
}

frame.oninput = () =>
  timed(() => nv1.setFrame4D(nv1.volumes[0].id, frame.valueAsNumber))

loadBtn.onclick = () =>
  timed(async () => {
    await nv1.loadVolumes([
      {
        url: urlInput.value,
        urlIndex: urlIndexInput.value || undefined,
        isLazy4D: true,
      },
    ])
    frame.max = String((nv1.volumes[0].frameSource?.count ?? 1) - 1)
    frame.value = '0'
  })
await loadBtn.onclick()
