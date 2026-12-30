/**
 * The canvas: its 2D pan and zoom, the point under a pixel and where a
 * point lands, the slide plane of a whole-slide image, the statistics of
 * a chunked volume, and what the page saves or loads as a whole.
 */

import { nameFor, SLICE_TYPES } from '../views'
import {
  choice,
  clamp,
  flag,
  integer,
  number,
  numbers,
  type Params,
  pointIfGiven,
  put,
  strings,
  text,
  windowBound,
} from './params'
import { pickIndex } from './pick'
import type {
  DocumentOptions,
  Handlers,
  NiiVueHost,
  SlideChannel,
  View,
} from './view'
import { LENGTH_UNITS } from './view'

const SAVES = ['document', 'volume', 'mesh', 'bitmap', 'drawing'] as const
const SLIDE_DRAWING = ['create', 'clear', 'undo', 'end'] as const
const CHANNEL_BLENDS = ['max', 'additive'] as const

/** The index of the one slide channel named `name`, case and edge spaces ignored as `pickIndex` does. */
function channelByName(
  channels: readonly Readonly<SlideChannel>[] | null | undefined,
  name: string,
): number {
  if (!channels) throw new Error("This page's NiiVue has no slide plane.")
  const wanted = name.trim().toLowerCase()
  const hits = channels.flatMap((c, i) =>
    c.name.trim().toLowerCase() === wanted ? [i] : [],
  )
  if (hits.length === 1) return hits[0]
  if (hits.length > 1)
    throw new Error(
      `Slide channels ${hits.join(', ')} are all named "${name}"; give the index.`,
    )
  throw new Error(
    `No slide channel is named "${name}". Channels: ${channels.map((c, i) => `${i} (${c.name})`).join(', ')}.`,
  )
}

/** The slide plane's channels, blend and colour management; JSON carries a default (NaN) bound as null. */
export function slideState(view: View) {
  const channels = view.slideChannels
  return channels
    ? {
        channels,
        channelBlend: view.slideChannelBlend,
        colorManagement: view.slideColorManagement,
        ...(view.slidePlaneIndex ? { planeIndex: view.slidePlaneIndex } : {}),
        ...(view.slidePlanes ? { planes: view.slidePlanes } : {}),
      }
    : {}
}

/** The handlers for the viewport, point mapping, slide, chunk and file tools. */
export function viewportHandlers(host: NiiVueHost): Handlers {
  const { view } = host

  const reported = () => ({
    ...(view.getViewport ? { viewport: view.getViewport() } : {}),
  })

  return {
    set_viewport(params: Params) {
      host.beforeAnswer?.()
      let changed = false
      const pan = numbers(params, 'pan', 2)
      const zoom = number(params, 'zoom')
      if (pan || zoom !== undefined) {
        if (!view.setViewport || !view.getViewport)
          throw new Error("This page's NiiVue cannot pan or zoom its canvas.")
        if (zoom !== undefined && zoom <= 0)
          throw new Error('zoom must be above 0.')
        const now = view.getViewport()
        view.setViewport({
          pan: pan ? [pan[0], pan[1]] : now.pan,
          zoom: zoom ?? now.zoom,
        })
        changed = true
      }
      const bounds = params?.bounds
      if (bounds !== undefined) {
        if (bounds === null) {
          if (!view.clearBounds)
            throw new Error("This page's NiiVue cannot bound its drawing.")
          view.clearBounds()
        } else {
          if (!view.setBounds)
            throw new Error("This page's NiiVue cannot bound its drawing.")
          const box = numbers(params, 'bounds', 4)
          if (!box || box.some((v) => v < 0 || v > 1))
            throw new Error(
              'bounds must be [x1, y1, x2, y2], each 0 to 1, or null.',
            )
          view.setBounds([box[0], box[1], box[2], box[3]])
        }
        changed = true
      }
      if (flag(params, 'reset')) {
        if (!view.setViewport)
          throw new Error("This page's NiiVue cannot pan or zoom its canvas.")
        view.setViewport({ pan: [0, 0], zoom: 1 })
        changed = true
      }
      if (!changed)
        throw new Error(
          'set_viewport needs something to set: pan, zoom, bounds or reset.',
        )
      view.drawScene()
      return reported()
    },

    map_point(params: Params) {
      host.beforeAnswer?.()
      const canvas = numbers(params, 'canvas', 2)
      const mm = pointIfGiven(params, 'mm')
      const vox = pointIfGiven(params, 'vox')
      if (!canvas && !mm && !vox)
        throw new Error('map_point needs canvas ([x, y] pixels), mm or vox.')
      const out: Record<string, unknown> = {}
      if (canvas) {
        if (!view.hitTest || !view.canvasToMM)
          throw new Error(
            "This page's NiiVue cannot say what is under a pixel.",
          )
        const hit = view.hitTest(canvas[0], canvas[1])
        out.canvas = canvas
        out.hit = hit
          ? { ...hit, slice: nameFor(SLICE_TYPES, hit.sliceType) }
          : null
        const at = view.canvasToMM(canvas[0], canvas[1])
        out.mm = at
        if (at) out.frac = Array.from(view.model.mm2scene(at))
      }
      if (mm) {
        if (!view.mmToCanvas)
          throw new Error(
            "This page's NiiVue cannot place a point on its canvas.",
          )
        out.mm = mm
        out.frac = Array.from(view.model.mm2scene(mm))
        out.canvas = view.mmToCanvas(mm)
      }
      if (vox) {
        if (!view.vox2frac)
          throw new Error("This page's NiiVue cannot place a voxel.")
        const frac = view.vox2frac(vox)
        out.vox = vox
        out.frac = frac
        out.mm = Array.from(view.model.scene2mm(frac))
        if (view.mmToCanvas) {
          const at = out.mm as number[]
          out.canvas = view.mmToCanvas([at[0], at[1], at[2]])
        }
      }
      if ('mm' in out) out.unit = 'mm'
      return out
    },

    sample_point(params: Params) {
      host.beforeAnswer?.()
      const given = pointIfGiven(params, 'mm')
      const vox = pointIfGiven(params, 'vox')
      if (given && vox)
        throw new Error('sample_point takes mm or vox, not both.')
      if (!view.sampleVolumes || !view.sampleMeshes)
        throw new Error("This page's NiiVue cannot sample a point.")
      const at = vox ? view.vox2mm?.(vox) : (given ?? view.getCrosshairPos())
      if (!at) throw new Error('vox needs a base volume; give mm instead.')
      const mm: [number, number, number] = [at[0], at[1], at[2]]
      const volumes = view.sampleVolumes(mm)
      const meshes = view.sampleMeshes(mm)
      if (!volumes.length && !meshes.length)
        throw new Error('No volume or triangulated mesh is loaded.')
      return { mm, volumes, meshes }
    },

    set_slide(params: Params) {
      host.beforeAnswer?.()
      // Channel arguments are checked first.
      const channels = view.slideChannels
      const channel =
        typeof params?.channel === 'string'
          ? channelByName(channels, params.channel)
          : integer(params, 'channel')
      // Only the keys given: setChannel resets a bound that is present but undefined.
      const update: Partial<SlideChannel> = {}
      put(update, 'visible', flag(params, 'visible'))
      put(update, 'colormap', text(params, 'colormap'))
      // An exact colour: a black-to-colour ramp, as core's addChannelColormap.
      const hex = text(params, 'color')?.replace(/^#/, '').toLowerCase()
      if (hex !== undefined && !/^[0-9a-f]{6}$/.test(hex))
        throw new Error(`color must be #rrggbb, not "${params?.color}".`)
      if (hex && update.colormap)
        throw new Error('Give colormap or color, not both.')
      if (hex && !view.addColormap)
        throw new Error("This page's NiiVue cannot add a colormap.")
      if (hex) update.colormap = `#${hex}`
      put(update, 'calMin', windowBound(params, 'cal_min'))
      put(update, 'calMax', windowBound(params, 'cal_max'))
      const hasUpdate = Object.keys(update).length > 0
      const blend = choice(params, 'channel_blend', CHANNEL_BLENDS)
      const colorManagement = flag(params, 'color_management')
      const plane = blend || colorManagement !== undefined
      if ((channel !== undefined || hasUpdate || plane) && !channels)
        throw new Error("This page's NiiVue has no slide plane.")
      if (hasUpdate && channel === undefined)
        throw new Error(
          'visible, colormap, color, cal_min and cal_max need a channel.',
        )
      if (channel !== undefined && !hasUpdate)
        throw new Error(
          'channel needs something to set: visible, colormap, color, cal_min or cal_max.',
        )
      const planeArg = params?.plane as Params | undefined
      const planeIndex =
        planeArg === undefined || planeArg === null
          ? undefined
          : {
              z: integer(planeArg, 'z', 0) ?? 0,
              t: integer(planeArg, 't', 0) ?? 0,
            }
      const nearest = flag(params, 'nearest')
      const planes = view.slidePlanes
      if (
        (planeIndex || nearest !== undefined) &&
        (!planes ||
          !view.setSlidePlaneIndex ||
          !view.setSlidePlaneInterpolation)
      )
        throw new Error("This page's NiiVue has no slide plane.")
      // The switch itself is async: an out-of-range plane must fail before
      // the other changes apply.
      if (
        planes &&
        planeIndex &&
        !(planeIndex.z < planes.z && planeIndex.t < planes.t)
      )
        throw new RangeError(
          `NVSlide has planes z < ${planes.z}, t < ${planes.t}, got {z: ${planeIndex.z}, t: ${planeIndex.t}}`,
        )
      // Clearing the plane first would drop the other plane changes unseen.
      if (
        (channel !== undefined ||
          plane ||
          planeIndex ||
          nearest !== undefined) &&
        flag(params, 'clear_plane')
      )
        throw new Error(
          'clear_plane cannot be combined with channel, channel_blend, color_management, plane or nearest.',
        )
      if (channels && channel !== undefined && channel >= channels.length)
        throw new RangeError(`NVSlide has no channel ${channel}`)
      // All or nothing: crossed bounds are refused before a color registers
      // its colormap. NaN (null) bounds take the stored range's ends.
      if (channels && channel !== undefined && hex) {
        const ch = channels[channel]
        const lo = update.calMin ?? ch?.calMin ?? Number.NaN
        const hi = update.calMax ?? ch?.calMax ?? Number.NaN
        if (Number.isFinite(lo) && Number.isFinite(hi) && !(lo < hi))
          throw new RangeError(`cal_min ${lo} must be below cal_max ${hi}`)
      }
      const level = params?.level
      const levelIndex =
        level === undefined || level === null
          ? undefined
          : integer(params, 'level')
      const drawing = choice(params, 'drawing', SLIDE_DRAWING)
      const maxRaster = integer(params, 'max_raster', 1)
      // Every requested op is checked before the first change, so a missing
      // one leaves the slide as it was.
      if (level !== undefined && !view.setSlidePlaneLevel)
        throw new Error("This page's NiiVue has no slide plane.")
      if (flag(params, 'clear_plane') && !view.clearSlidePlane)
        throw new Error("This page's NiiVue has no slide plane.")
      if (channel !== undefined && !view.setSlideChannel)
        throw new Error("This page's NiiVue cannot change slide channels.")
      if (blend && !view.setSlideChannelBlend)
        throw new Error("This page's NiiVue cannot change the channel blend.")
      if (colorManagement !== undefined && !view.setSlideColorManagement)
        throw new Error(
          "This page's NiiVue cannot change slide colour management.",
        )
      const step =
        drawing &&
        {
          create: view.createSlideDrawing
            ? () => {
                view.createSlideDrawing?.(
                  maxRaster === undefined ? undefined : { maxRaster },
                )
              }
            : undefined,
          // Called through view: NiiVue's own reach this for the drawing.
          clear: view.clearSlideDrawing
            ? () => view.clearSlideDrawing?.()
            : undefined,
          undo: view.slideDrawUndo ? () => view.slideDrawUndo?.() : undefined,
          end: view.slideDrawEnd ? () => view.slideDrawEnd?.() : undefined,
        }[drawing]
      if (drawing && !step)
        throw new Error("This page's NiiVue has no slide drawing.")
      let changed = false
      // First: setChannel is all-or-nothing, so a core rejection (unknown
      // colormap, crossed bounds) leaves the level and drawing untouched.
      if (channel !== undefined) {
        if (hex) {
          const [r, g, b] = [0, 2, 4].map((i) =>
            Number.parseInt(hex.slice(i, i + 2), 16),
          )
          // Alpha as the bundled channel ramps have it.
          view.addColormap?.(`#${hex}`, {
            R: [0, r],
            G: [0, g],
            B: [0, b],
            A: [0, 128],
          })
        }
        view.setSlideChannel?.(channel, update)
        changed = true
      }
      if (blend) {
        view.setSlideChannelBlend?.(blend)
        changed = true
      }
      if (colorManagement !== undefined) {
        view.setSlideColorManagement?.(colorManagement)
        changed = true
      }
      if (level !== undefined) {
        view.setSlidePlaneLevel?.(levelIndex)
        changed = true
      }
      if (nearest !== undefined) {
        view.setSlidePlaneInterpolation?.(nearest)
        changed = true
      }
      if (planeIndex) changed = true
      if (flag(params, 'clear_plane')) {
        view.clearSlidePlane?.()
        changed = true
      }
      if (step) {
        step()
        changed = true
      }
      if (!changed)
        throw new Error(
          'set_slide needs something to do: level, plane, nearest, clear_plane, drawing, channel, channel_blend or color_management.',
        )
      view.drawScene()
      const result = {
        ...(level === undefined ? {} : { level }),
        ...(drawing ? { drawing } : {}),
      }
      // The switch is async; false when a newer switch superseded it.
      return planeIndex && view.setSlidePlaneIndex
        ? view.setSlidePlaneIndex(planeIndex).then((planeCommitted) => ({
            ...result,
            planeCommitted,
            ...slideState(view),
          }))
        : { ...result, ...slideState(view) }
    },

    async sample_slide(params: Params) {
      host.beforeAnswer?.()
      const x = number(params, 'x')
      const y = number(params, 'y')
      if (x === undefined || y === undefined)
        throw new Error('sample_slide needs x and y, in slide base pixels.')
      const fetch = flag(params, 'fetch')
      if (!view.slideChannels || !view.slideSampleAt)
        throw new Error("This page's NiiVue has no slide plane.")
      if (fetch && !view.loadSlideSampleAt)
        throw new Error("This page's NiiVue cannot fetch slide tiles.")
      const slide = fetch
        ? await view.loadSlideSampleAt?.(x, y)
        : view.slideSampleAt(x, y)
      if (!slide) throw new Error("This page's NiiVue has no slide plane.")
      return { slide }
    },

    chunk_stats(params: Params) {
      host.beforeAnswer?.()
      if (!view.chunkStreamStats)
        throw new Error("This page's NiiVue streams no chunked volumes.")
      if (flag(params, 'rebake')) {
        if (!view.rebakeChunkedOverlays)
          throw new Error("This page's NiiVue cannot rebake its overlays.")
        view.rebakeChunkedOverlays()
      }
      const out: Record<string, unknown> = { stream: view.chunkStreamStats() }
      if (view.chunkTimingStats) out.timing = view.chunkTimingStats()
      if (view.lodCompensation) out.lodCompensation = view.lodCompensation()
      if (flag(params, 'reset_timing')) {
        if (!view.resetChunkTiming)
          throw new Error("This page's NiiVue keeps no chunk timing.")
        view.resetChunkTiming()
        out.timingReset = true
      }
      return out
    },

    async save(params: Params) {
      host.beforeAnswer?.()
      const what = choice(params, 'what', SAVES)
      if (!what) throw new Error(`save needs what: one of ${SAVES.join(', ')}.`)
      const filename = text(params, 'filename')
      switch (what) {
        case 'document': {
          if (!view.saveDocument)
            throw new Error("This page's NiiVue cannot save a document.")
          const options: DocumentOptions = {}
          const never = strings(params, 'settings_never_saved')
          const always = strings(params, 'settings_always_saved')
          if (never || always)
            options.settings = {
              ...(never ? { neverSave: never } : {}),
              ...(always ? { alwaysSave: always } : {}),
            }
          const format = choice(params, 'format', ['json', 'cbor'] as const)
          if (format) options.format = format
          const name = filename ?? 'scene.nvd'
          await view.saveDocument(name, options)
          return { saved: what, filename: name }
        }
        case 'volume': {
          if (!view.saveVolume)
            throw new Error("This page's NiiVue cannot save a volume.")
          const index = pickIndex(view.volumes, params?.volume, 'volume', 0)
          const drawing = flag(params, 'drawing') ?? false
          await view.saveVolume({
            ...(filename ? { filename } : {}),
            isSaveDrawing: drawing,
            volumeByIndex: index,
          })
          return {
            saved: what,
            volume: view.volumes[index].name,
            drawing,
            ...(filename ? { filename } : {}),
          }
        }
        case 'mesh': {
          if (!view.saveMesh || !view.meshes)
            throw new Error("This page's NiiVue cannot save a mesh.")
          const index = pickIndex(view.meshes, params?.mesh, 'mesh', 0)
          await view.saveMesh(index, filename)
          return {
            saved: what,
            mesh: view.meshes[index].name ?? index,
            filename: filename ?? 'mesh.mz3',
          }
        }
        case 'bitmap': {
          if (!view.saveBitmap)
            throw new Error("This page's NiiVue cannot save a picture.")
          const quality = number(params, 'quality')
          await view.saveBitmap(
            filename,
            quality === undefined ? undefined : clamp(quality, 0, 1),
          )
          return { saved: what, filename: filename ?? 'myBitmap.png' }
        }
        case 'drawing': {
          if (!view.saveDrawing)
            throw new Error("This page's NiiVue cannot save a drawing.")
          await view.saveDrawing(filename)
          return { saved: what, filename: filename ?? 'drawing.nii' }
        }
      }
    },

    get_custom_data() {
      if (!('customData' in view))
        throw new Error("This page's NiiVue has no custom data.")
      return { customData: view.customData ?? null }
    },

    set_custom_data(params: Params) {
      if (!('customData' in view))
        throw new Error("This page's NiiVue has no custom data.")
      const clear = params.clear === true
      if (!clear && params.value === undefined)
        throw new Error('set_custom_data needs a value, or clear.')
      view.customData = clear ? undefined : params.value
      return { customData: view.customData ?? null }
    },

    async load_document(params: Params) {
      host.beforeAnswer?.()
      if (!view.loadDocument)
        throw new Error("This page's NiiVue cannot load a document.")
      const url = text(params, 'url')
      if (!url) throw new Error('load_document needs a url.')
      const fill = choice(params, 'fill', ['default', 'current'] as const)
      const spatialUnit = choice(params, 'unit', LENGTH_UNITS)
      try {
        await view.loadDocument(url, { fill, spatialUnit })
      } catch (error) {
        const why = error instanceof Error ? error.message : String(error)
        throw new Error(`The document at ${url} could not be loaded: ${why}`)
      }
      view.drawScene()
      return {
        url,
        ...(fill ? { fill } : {}),
        volumes: view.volumes.map((v) => v.name),
        ...(view.meshes
          ? { meshes: view.meshes.map((m) => m.name ?? '') }
          : {}),
      }
    },
  }
}
