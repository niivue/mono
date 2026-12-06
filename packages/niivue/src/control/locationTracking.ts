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
  getVoxelRGBA,
  getVoxelValue,
  shownFrame,
  spatialUnit,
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
  let deci = dynamicDecimals(fov * 0.001)
  const mm = ctx.model.scene2mm(ctx.model.scene.crosshairPos)
  function flt2str(flt: number, decimals = 0): string {
    return parseFloat(Number(flt).toFixed(decimals)).toString()
  }
  let str = `${flt2str(mm[0], deci)}\u00D7${flt2str(mm[1], deci)}\u00D7${flt2str(mm[2], deci)}`
  // A lazy (frame source) volume holds one frame of `count`.
  const back = ctx.volumes[0]
  if (back && (back.frameSource?.count ?? back.nFrame4D ?? 1) > 1) {
    str += `\u00D7${flt2str(shownFrame(back))}`
  }
  // Scene units follow the base volume; name any but mm (e.g. OME-Zarr's um).
  const unit = spatialUnit(back?.hdr.xyzt_units ?? 0).label
  if (unit !== 'mm') str += ` ${unit}`
  // Voxel-based layer intensity
  if (ctx.volumes.length > 0) {
    let valStr = ' = '
    for (let i = 0; i < ctx.volumes.length; i++) {
      const vol = ctx.volumes[i]
      const vox = NVTransforms.mm2vox(vol, mm)
      const frame = vol.frame4D ?? 0
      let flt = getVoxelValue(vol, vox[0], vox[1], vox[2], frame)
      deci = 3
      if (isApproximate(vol, vox)) valStr += '~'
      if (isPaqd(vol.hdr) && vol.colormapLabel) {
        const lut = vol.colormapLabel
        const raw = getVoxelRGBA(vol, vox[0], vox[1], vox[2])
        if (raw[2] > 2 && lut.labels) {
          const pct1 = Math.round((100 * raw[2]) / 255)
          // R and G hold label values; labels is indexed from lut.min.
          const min = lut.min ?? 0
          valStr += `${lut.labels[raw[0] - min] ?? `label(${raw[0]})`} (${pct1}%)`
          if (raw[3] > 2) {
            const pct2 = Math.round((100 * raw[3]) / 255)
            valStr += ` ${lut.labels[raw[1] - min] ?? `label(${raw[1]})`} (${pct2}%)`
          }
        }
      } else if (vol.colormapLabel) {
        const lut = vol.colormapLabel
        const labelIdx = Math.round(flt)
        const labelMin = lut.min ?? 0
        const labelMax = lut.max ?? 0
        if (labelIdx >= labelMin && labelIdx <= labelMax && lut.labels) {
          const localIdx = labelIdx - labelMin
          valStr += lut.labels[localIdx] ?? `label(${labelIdx})`
        } else {
          valStr += flt2str(flt, deci)
        }
      } else {
        valStr += flt2str(flt, deci)
      }
      if (ctx.volumes[i].isImaginary) {
        flt = getVoxelValue(ctx.volumes[i], vox[0], vox[1], vox[2], frame)
        // TODO: read imaginary component when complex data support is added
        if (flt >= 0) {
          valStr += '+'
        }
        valStr += flt2str(flt, deci)
      }
      valStr += '   '
    }
    str += valStr
    // Drawing bitmap label
    if (ctx.volumes.length > 0) {
      const back = ctx.volumes[0]
      const dims = back.dimsRAS
      if (dims) {
        const nv = dims[1] * dims[2] * dims[3]
        if (ctx.model.drawingVolume) {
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
    }
  }
  if (slide) {
    const values = slide.samples.map((s) =>
      s.value === null ? '-' : flt2str(s.value, 3),
    )
    str += ` ${slide.name}: ${values.join(' ')}`
  }
  const frac = ctx.model.scene.crosshairPos
  const vox = ctx.model.scene2vox(frac)
  const msg: NiiVueLocation = {
    mm: [mm[0], mm[1], mm[2]],
    axCorSag,
    vox: [vox[0], vox[1], vox[2]],
    frac: [frac[0], frac[1], frac[2]],
    xy: [ctx.lastPointerX, ctx.lastPointerY],
    values: ctx.volumes.map((v) => {
      const vvox = NVTransforms.mm2vox(v, mm)
      const val = getVoxelValue(v, vvox[0], vvox[1], vvox[2], v.frame4D ?? 0)
      const entry: NiiVueLocationValue = {
        name: v.name,
        value: val,
        id: v.id ?? v.name,
        mm: [mm[0], mm[1], mm[2]],
        vox: [vvox[0], vvox[1], vvox[2]],
      }
      if (isApproximate(v, vvox)) entry.approximate = true
      if (isPaqd(v.hdr) && v.colormapLabel) {
        const lut = v.colormapLabel
        const raw = getVoxelRGBA(v, vvox[0], vvox[1], vvox[2])
        if (raw[2] > 2 && lut.labels) {
          entry.label =
            lut.labels[raw[0] - (lut.min ?? 0)] ?? `label(${raw[0]})`
        }
      } else if (v.colormapLabel) {
        const lut = v.colormapLabel
        const labelIdx = Math.round(val)
        const labelMin = lut.min ?? 0
        const labelMax = lut.max ?? 0
        if (labelIdx >= labelMin && labelIdx <= labelMax && lut.labels) {
          entry.label = lut.labels[labelIdx - labelMin]
        }
      }
      return entry
    }),
    string: str,
  }
  if (slide) msg.slide = slide
  return msg
}
