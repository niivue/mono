import type { LUT } from '@/NVTypes'

export type LayerReadResult = {
  values: Float32Array
  nFrame4D: number
  colormapLabel?: LUT | null
  colormapType?: number
  isTransparentBelowCalMin?: boolean
}
