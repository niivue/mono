import NVViewGL from '@/gl/NVViewGL'
import NVViewGPU from '@/wgpu/NVViewGPU'
import { createViewLifecycle } from './viewLifecycle'

export const {
  attachTo,
  attachToCanvas,
  recreateView,
  reinitializeView,
  unregister,
} = createViewLifecycle(
  { webgl2: NVViewGL, webgpu: NVViewGPU },
  { webgpu: () => !!navigator.gpu },
)
