import type { vec3 } from 'gl-matrix'
import { getDrawingBitmap } from '@/drawing/drawingManager'
import * as NVTransforms from '@/math/NVTransforms'
import { isPaqd } from '@/NVConstants'
import type {
  LUT,
  NiiVueLocation,
  NiiVueLocationSlide,
  NiiVueLocationValue,
  NVImage,
  NVMesh as NVMeshType,
} from '@/NVTypes'
import { drawingLut } from '@/view/NVDrawingTexture'
import {
  displayUnit,
  getVoxelRGBA,
  getVoxelValue,
  shownFrame,
} from '@/volume/utils'

export interface LocationContext {
  volumes: NVImage[]
  meshes: NVMeshType[]
  model: {
    sceneExtentsMinMax: () => [vec3, vec3, vec3]
    scene2mm: (pos: vec3) => vec3
    scene2vox: (pos: vec3) => vec3
    scene: { crosshairPos: vec3 }
    drawingVolume: NVImage | null
    draw: { colormap: string }
  }
  _drawLut: LUT | null
  _drawLutKey?: string
  lastPointerX: number
  lastPointerY: number
}

/** A streamed volume read from its coarse floor at `vox`, not a brick. */
function isApproximate(vol: NVImage, vox: ArrayLike<number>): boolean {
  return !vol.img && vol.voxelValue?.(vox[0], vox[1], vox[2]).exact === false
}

/**
 * Build a NiiVueLocation message from the current crosshair position, with
 * `slide` (the slide plane's samples there) when given.
 * Returns null if there are no volumes, meshes or slide to report on, unless `always`.
 * May lazily build and mutate `ctx._drawLut` when a drawing is present.
 */
export function buildLocationMessage(
  ctx: LocationContext,
  axCorSag: number,
  slide: NiiVueLocationSlide | null = null,
  always = false,
): NiiVueLocation | null {
  if (!always && ctx.volumes.length === 0 && ctx.meshes.length === 0 && !slide)
    return null
  // Dynamic decimal places based on field of view
  const [, , range] = ctx.model.sceneExtentsMinMax()
  const fov = Math.max(Math.max(range[0], range[1]), range[2])
  function dynamicDecimals(flt: number): number {
    return Math.max(0.0, -Math.ceil(Math.log10(Math.abs(flt))))
  }
  // `mm` is in mm; the text shows the background's own unit (e.g. OME-Zarr's um).
  const unit = displayUnit(ctx.volumes)
  const deci = dynamicDecimals((fov * 0.001) / unit.mm)
  const mm = ctx.model.scene2mm(ctx.model.scene.crosshairPos)
  function flt2str(flt: number, decimals = 0): string {
    return parseFloat(Number(flt).toFixed(decimals)).toString()
  }
  let str = [mm[0], mm[1], mm[2]]
    .map((v) => flt2str(v / unit.mm, deci))
    .join('\u00D7')
  // A lazy (frame source) volume holds one frame of `count`.
  const back = ctx.volumes[0]
  if (back && (back.frameSource?.count ?? back.nFrame4D ?? 1) > 1) {
    str += `\u00D7${flt2str(shownFrame(back))}`
  }
  if (unit.label !== 'mm') str += ` ${unit.label}`
  // Voxel-based layer intensity + location values in a single pass
  const values: NiiVueLocationValue[] = []
  if (ctx.volumes.length > 0) {
    let valStr = ' = '
    for (const vol of ctx.volumes) {
      const vvox = NVTransforms.mm2vox(vol, mm)
      const val = getVoxelValue(
        vol,
        vvox[0],
        vvox[1],
        vvox[2],
        vol.frame4D ?? 0,
      )
      const entry: NiiVueLocationValue = {
        name: vol.name,
        value: val,
        id: vol.id,
        mm: [mm[0], mm[1], mm[2]],
        vox: [vvox[0], vvox[1], vvox[2]],
      }
      if (isApproximate(vol, vvox)) {
        entry.approximate = true
        valStr += '~'
      }
      if (isPaqd(vol.hdr) && vol.colormapLabel) {
        const lut = vol.colormapLabel
        const raw = getVoxelRGBA(vol, vvox[0], vvox[1], vvox[2])
        if (raw[2] > 2 && lut.labels) {
          // R and G hold label values; labels is indexed from lut.min.
          const min = lut.min ?? 0
          const label1 = lut.labels[raw[0] - min] ?? `label(${raw[0]})`
          entry.label = label1
          valStr += `${label1} (${Math.round((100 * raw[2]) / 255)}%)`
          if (raw[3] > 2) {
            const label2 = lut.labels[raw[1] - min] ?? `label(${raw[1]})`
            valStr += ` ${label2} (${Math.round((100 * raw[3]) / 255)}%)`
          }
        }
      } else if (vol.colormapLabel) {
        const lut = vol.colormapLabel
        const labelIdx = Math.round(val)
        const labelMin = lut.min ?? 0
        const labelMax = lut.max ?? 0
        if (labelIdx >= labelMin && labelIdx <= labelMax && lut.labels) {
          const label = lut.labels[labelIdx - labelMin]
          entry.label = label
          valStr += label ?? `label(${labelIdx})`
        } else {
          valStr += flt2str(val, 3)
        }
      } else {
        valStr += flt2str(val, 3)
      }
      if (vol.isImaginary) {
        // TODO: read imaginary component when complex data support is added
        if (val >= 0) valStr += '+'
        valStr += flt2str(val, 3)
      }
      valStr += '   '
      values.push(entry)
    }
    str += valStr
    // Drawing bitmap label
    const dims = back.dimsRAS
    if (dims && ctx.model.drawingVolume) {
      const nv = dims[1] * dims[2] * dims[3]
      const bitmap = getDrawingBitmap(ctx.model.drawingVolume)
      if (bitmap.length === nv) {
        const vox = ctx.model.scene2vox(ctx.model.scene.crosshairPos)
        // Off the volume (a crosshair out on a slide plane): no label,
        // rather than a wrapped index into another row.
        const inside = [0, 1, 2].every(
          (i) => vox[i] >= 0 && vox[i] < dims[i + 1],
        )
        const vx = vox[0] + vox[1] * dims[1] + vox[2] * dims[1] * dims[2]
        const drawVal = inside ? bitmap[vx] : 0
        if (drawVal > 0) {
          const lut = drawingLut(ctx, ctx.model.draw.colormap)
          const localIdx = drawVal - (lut.min ?? 0)
          const label = lut.labels?.[localIdx]
          str += label ? ` ${label}` : ` draw:${drawVal}`
        }
      }
    }
  }
  if (slide) {
    const slideValues = slide.samples.map((s) =>
      s.value === null ? '-' : flt2str(s.value, 3),
    )
    str += ` ${slide.name}: ${slideValues.join(' ')}`
  }
  const frac = ctx.model.scene.crosshairPos
  const vox = ctx.model.scene2vox(frac)
  const msg: NiiVueLocation = {
    mm: [mm[0], mm[1], mm[2]],
    unit: 'mm',
    axCorSag,
    vox: [vox[0], vox[1], vox[2]],
    frac: [frac[0], frac[1], frac[2]],
    xy: [ctx.lastPointerX, ctx.lastPointerY],
    values,
    string: str,
  }
  if (slide) msg.slide = slide
  return msg
}
