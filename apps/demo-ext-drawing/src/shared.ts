import NiiVue from '@niivue/niivue'
import { demoVolumeUrl } from './timing'

export function $<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id)
  if (!el) throw new Error(`Element #${id} not found`)
  return el as T
}

/**
 * Page setup shared by the demos: NiiVue on #gl1 with the MNI volume (or the
 * one `?volume=` names), an
 * extension context reporting the location, the WebGPU checkbox and the
 * slice type menu.
 */
export async function setupDemo() {
  const status = $('status')
  const sliceTypeSelect = $<HTMLSelectElement>('sliceType')
  const useWebGPUCb = $<HTMLInputElement>('useWebGPU')
  // ?backend=webgpu|webgl2 as the other demos; else NiiVue's default.
  const backendParam = new URLSearchParams(location.search).get('backend')
  const nv = new NiiVue(
    backendParam === 'webgpu' || backendParam === 'webgl2'
      ? { backend: backendParam }
      : {},
  )
  const ctx = nv.createExtensionContext()

  ctx.on('locationChange', (e) => {
    $('location').innerHTML = `&nbsp;&nbsp;${e.detail.string}`
  })

  const canvas = $<HTMLCanvasElement>('gl1')
  await nv.attachToCanvas(canvas)
  await nv.loadVolumes([{ url: demoVolumeUrl() }])

  // Detect actual backend and sync checkbox
  useWebGPUCb.checked = nv.backend === 'webgpu'
  useWebGPUCb.onchange = async () => {
    const backend = useWebGPUCb.checked ? 'webgpu' : 'webgl2'
    status.textContent = `Switching to ${backend}…`
    const ok = await nv.reinitializeView({ backend })
    useWebGPUCb.checked = nv.backend === 'webgpu'
    status.textContent = ok
      ? `Backend: ${nv.backend}`
      : `Failed to switch to ${backend}`
  }

  sliceTypeSelect.onchange = () => {
    nv.sliceType = parseInt(sliceTypeSelect.value, 10)
  }

  return { nv, ctx, status, canvas }
}
