import type { LUT } from '@/NVTypes'

export type LayerReadResult = {
  values: Float32Array
  nFrame4D: number
  /** Default window and negative colormap, when the format implies them. */
  calMin?: number
  calMax?: number
  colormapNegative?: string
  isHiddenLabelCulled?: boolean
  colormapLabel?: LUT | null
  colormapType?: number
  isTransparentBelowCalMin?: boolean
}
