import type { LineData } from '@niivue/uikit'
import { mat4, vec3, vec4 } from 'gl-matrix'
import * as NVTransforms from '@/math/NVTransforms'
import { createSliceFrame, type SliceFrame } from '@/math/sliceFrame'
import * as NVConstants from '@/NVConstants'
import type NVModel from '@/NVModel'
import type {
  CustomLayoutTile,
  HeroPosition,
  NVGlobalCamera,
  Rotation2D,
  ViewHitTest,
} from '@/NVTypes'
import { getAxisColor } from '@/view/crosshairColor'
import { isMatRASAxisAligned } from '@/volume/ChunkExplode'
import type { BuildLineFn } from './NVLine'
import { projectMMToCanvas } from './sliceUtils'

// ---------- Types ----------

export type ScreenInfo = { mnMM: vec3; mxMM: vec3; fovMM: vec3 }

export type SliceTile = {
  leftTopWidthHeight?: number[]
  axCorSag: number
  screen?: ScreenInfo
  azimuth?: number
  elevation?: number
  sliceMM?: number
  renderOrientation?: number
  crossLines?: { axialMM: number[]; coronalMM: number[]; sagittalMM: number[] }
  showLabels?: boolean
  /** Clockwise clip-space turn of a 2D tile (see {@link slice2DTransform}); absent is 0. */
  clipRot?: Rotation2D
  /** Set on 2D tiles drawn in image space; absent means world-aligned. */
  frame?: SliceFrame
  // Cached during render loop for fast interactive picking
  mvpMatrix?: mat4
  planeNormal?: vec3
  planePoint?: vec3
  // --- Multi-instance fields (used when controller is in `instances` mode) ---
  /** Per-instance 2D pan override (canvas-space normalized) */
  pan?: [number, number]
  /** Per-instance 2D zoom override */
  zoom?: number
  /** Per-instance volume identifier (selects which loaded volume this tile renders) */
  volumeId?: string
  /** When set to `'global3d'`, this tile renders into a shared 3D scene */
  space?: 'canvas' | 'global3d'
  /** Global-space position in world units (used when `space === 'global3d'`) */
  position?: [number, number, number]
  /** Global-space scale (uniform scalar or per-axis vec3) */
  scale?: number | [number, number, number]
  /** Global-space Euler rotation in radians [x, y, z] */
  orientation?: [number, number, number]
  /** Shared 3D camera (passed through from controller) */
  globalCamera?: NVGlobalCamera
}

/**
 * Deep copy of a tile for hand-out to callers outside the renderer.
 *
 * A tile is plain data (numbers, tuples, gl-matrix typed arrays, and small
 * plain objects such as `screen`, `crossLines` and `globalCamera`), so a
 * structured clone copies every nested level. The renderer reads and rewrites
 * these tiles each frame (`screen.mnMM` feeds the next MVP), so a shallow copy
 * would hand a consumer a live reference into the layout.
 */
export function cloneSliceTile(tile: SliceTile): SliceTile {
  const clone = structuredClone(tile)
  const geometry = zoomGeometry.get(tile)
  if (geometry) zoomGeometry.set(clone, geometry)
  return clone
}

export type SliceLayoutConfig = {
  canvasWH: [number, number]
  extentsMin: vec3
  extentsMax: vec3
  sliceType: number
  tileMargin?: number
  isRadiologicalConvention?: boolean
  /** Sagittal nose direction; null/undefined follows `isRadiologicalConvention`. */
  isSagittalNoseLeft?: boolean | null
  rotation2D?: Rotation2D
  isFlipped2DHorizontal?: boolean
  isFlipped2DVertical?: boolean
  multiplanarLayout?: number
  multiplanarShowRender?: number
  sliceMosaicString?: string
  heroImageFraction?: number
  heroSliceType?: number
  heroPosition?: HeroPosition
  isMultiplanarEqualSize?: boolean
  isCrossLines?: boolean
  isCenterMosaic?: boolean
  isSingleViewFillCanvas?: boolean
  customLayout?: CustomLayoutTile[] | null
  /** The 2D zoom (`pan2Dxyzmm[3]`). Above 1, letterboxed single and
   * multiplanar slice tiles grow into the free space the zoomed slice reaches
   * (see {@link growZoomedTiles}). */
  zoom2D?: number
}

// ---------- Helpers ----------

/** The layout settings that decide which way a 2D tile faces. */
export type SliceOrientationSettings = {
  isRadiological: boolean
  isSagittalNoseLeft?: boolean | null
  rotation2D?: Rotation2D
  isFlipped2DHorizontal?: boolean
  isFlipped2DVertical?: boolean
}

/**
 * How a 2D tile draws H^h V^v R(rotation2D) of its base (radiological /
 * nose-left) view: toggle the base mirror and turn clockwise by `clipRot` in
 * clip space. A flip is drawn as the view from behind the slice, never as a
 * clip-space mirror, so back-face culling stays valid. Derived from
 * H R(t) = R(-t) H, V = R(180) H and H V = R(180).
 */
export function slice2DTransform(layout: SliceOrientationSettings): {
  isMirrorToggled: boolean
  clipRot: Rotation2D
} {
  const t = layout.rotation2D ?? 0
  const h = !!layout.isFlipped2DHorizontal
  const v = !!layout.isFlipped2DVertical
  const turn = h ? (v ? t + 180 : -t) : v ? 180 - t : t
  return {
    isMirrorToggled: h !== v,
    clipRot: NVConstants.normalizeRotation2D(turn),
  }
}

/** In-plane [u, v] extents as on-screen [width, height]; a quarter turn swaps. */
const screenWH = (uv: ArrayLike<number>, rotation2D = 0): [number, number] =>
  rotation2D % 180 ? [uv[1], uv[0]] : [uv[0], uv[1]]

/**
 * Whether sagittal tiles draw the nose (anterior) on the left.
 *
 * `isSagittalNoseLeft` wins when set; left `null`/`undefined` it follows
 * `isRadiological`, which is how sagittal tiles were drawn before the two were
 * separated (radiological: nose left; neurological: nose right).
 */
export function sagittalNoseLeft(layout: SliceOrientationSettings): boolean {
  return layout.isSagittalNoseLeft ?? layout.isRadiological
}

/**
 * Whether a 2D tile's horizontal screen axis runs against its first in-plane
 * world axis (+X for axial/coronal, +Y for sagittal).
 *
 * Axial and coronal mirror under radiological convention; sagittal mirrors when
 * the nose points left. This is the flag {@link NVTransforms.calculateMvpMatrix2D}
 * takes as `isRadiological` (it negates the ortho U bounds and pan U), and it has
 * to agree with the tile's azimuth from {@link sliceRotation} or the slice is
 * drawn off-screen. The 2D flips toggle it (see {@link slice2DTransform});
 * render tiles ignore them.
 */
export function isSliceMirrored(
  axCorSag: number,
  layout: SliceOrientationSettings,
): boolean {
  if (axCorSag === NVConstants.SLICE_TYPE.RENDER) return layout.isRadiological
  const base =
    axCorSag === NVConstants.SLICE_TYPE.SAGITTAL
      ? sagittalNoseLeft(layout)
      : layout.isRadiological
  return base !== slice2DTransform(layout).isMirrorToggled
}

/** Camera azimuth/elevation that puts a 2D slice orientation face-on. */
export function sliceRotation(
  sliceType: number,
  layout: SliceOrientationSettings,
): { azimuth: number; elevation: number } {
  const mirrored = isSliceMirrored(sliceType, layout)
  if (sliceType === NVConstants.SLICE_TYPE.SAGITTAL)
    return { azimuth: mirrored ? 90 : -90, elevation: 0 }
  if (sliceType === NVConstants.SLICE_TYPE.CORONAL)
    return { azimuth: mirrored ? 180 : 0, elevation: 0 }
  if (sliceType === NVConstants.SLICE_TYPE.AXIAL)
    return {
      azimuth: mirrored ? 180 : 0,
      elevation: mirrored ? -90 : 90,
    }
  return { azimuth: 0, elevation: 0 }
}

/** The orientation settings a layout config carries. */
const orientationOf = (
  config: SliceLayoutConfig,
): SliceOrientationSettings => ({
  isRadiological: config.isRadiologicalConvention ?? false,
  isSagittalNoseLeft: config.isSagittalNoseLeft ?? null,
  rotation2D: config.rotation2D,
  isFlipped2DHorizontal: config.isFlipped2DHorizontal,
  isFlipped2DVertical: config.isFlipped2DVertical,
})

// idxMap maps each orientation to [inPlaneU, inPlaneV, depth] indices into XYZ
const IDX_MAP = [
  [0, 1, 2],
  [0, 2, 1],
  [1, 2, 0],
] // axial, coronal, sagittal

/** Map pan2Dxyzmm (world X,Y,Z + zoom) to tile-local [panU, panV, zoom]. */
export function slicePanUV(
  pan: ArrayLike<number>,
  axCorSag: number,
): [number, number, number] {
  const map = IDX_MAP[axCorSag]
  return [pan[map[0]], pan[map[1]], pan[3] ?? 1]
}

/** World directions of a framed tile's [-U, +U, +V, -V], along its slice. */
export function tileAxisDirections(
  axCorSag: number,
  frame: SliceFrame,
): number[][] {
  const m = frame.toWorld
  const [u, v] = [IDX_MAP[axCorSag][0], IDX_MAP[axCorSag][1]].map((axis) => [
    m[4 * axis],
    m[4 * axis + 1],
    m[4 * axis + 2],
  ])
  return [u.map((x) => -x), u, v, v.map((x) => -x)]
}

/** {@link slicePanUV} for a tile: a framed tile turns the world pan into its space. */
export function tilePanUV(
  tile: SliceTile,
  pan: ArrayLike<number>,
): [number, number, number] {
  if (!tile.frame) return slicePanUV(pan, tile.axCorSag)
  const m = tile.frame.toAligned
  const turned = [0, 1, 2].map(
    (r) => m[r] * pan[0] + m[4 + r] * pan[1] + m[8 + r] * pan[2],
  )
  return slicePanUV([...turned, pan[3]], tile.axCorSag)
}

/**
 * A laid-out 2D tile's [mvp, model, normal, rayDir]. Both backends and picking
 * build their matrices here, so they cannot disagree.
 */
export function sliceTileMatrices(
  model: NVModel,
  tile: SliceTile,
  clipSpaceZeroToOne: boolean,
): [mat4, mat4, mat4, vec3] {
  const { mnMM, mxMM } = tile.screen as ScreenInfo
  const obliqueRAS = model.volumes[0]?.obliqueRAS
  const matrices = NVTransforms.calculateMvpMatrix2D(
    tile.leftTopWidthHeight as number[],
    mnMM as number[],
    mxMM as number[],
    tile.azimuth as number,
    tile.elevation as number,
    isSliceMirrored(tile.axCorSag, model.layout),
    // Framed tiles derive the ray below, from the framed camera
    tile.frame ? undefined : obliqueRAS,
    undefined,
    tilePanUV(tile, model.scene.pan2Dxyzmm),
    clipSpaceZeroToOne,
    tile.clipRot,
  )
  if (!tile.frame) return matrices
  const { toAligned, toWorld } = tile.frame
  const [mvp, modelMatrix, normalMatrix] = matrices
  // Normals transform by the inverse transpose, which matters under shear
  const normalToAligned = mat4.transpose(mat4.create(), toWorld)
  mat4.multiply(mvp, mvp, toAligned)
  mat4.multiply(modelMatrix, modelMatrix, toAligned)
  mat4.multiply(normalMatrix, normalMatrix, normalToAligned)
  // The volume ray march needs the ray of the camera actually drawn
  matrices[3] = NVTransforms.calculateRayDirection(
    mat4.clone(modelMatrix),
    obliqueRAS,
  )
  return matrices
}

/**
 * The scene bounds whose center the 2D windows are centered on, for
 * `NVTransforms.zoomPan2DAbout`: the volume center when tiles are framed.
 */
export function zoomExtents(
  model: NVModel,
  tiles: readonly SliceTile[] = [],
): [vec3, vec3] {
  const center = tiles.find((tile) => tile.frame)?.frame?.center
  return center ? [center, center] : [model.extentsMin, model.extentsMax]
}

/**
 * The frame that lines 2D tiles up with the image grid, or null to stay in
 * world space. Mosaic and custom layouts place slices by world mm, so they
 * stay in world space.
 */
function imageSpaceFrame(model: NVModel): SliceFrame | null {
  const { sliceAlignment, sliceType, mosaicString, customLayout } = model.layout
  if (
    sliceAlignment !== 'image' ||
    !model.tex2mm ||
    sliceType > NVConstants.SLICE_TYPE.MULTIPLANAR ||
    // Documents and Python can set null, which the layout takes as empty
    mosaicString?.trim() ||
    customLayout?.length
  ) {
    return null
  }
  return createSliceFrame(model.tex2mm)
}

/**
 * Widen a framed tile's depth, which sets its near and far planes, to hold the
 * whole scene. The volume alone would clip meshes that reach beyond it. The
 * in-plane bounds set the scale, so they stay.
 */
function fitSceneDepth(model: NVModel, tile: SliceTile): void {
  const { mnMM, mxMM } = tile.screen as ScreenInfo
  const m = (tile.frame as SliceFrame).toAligned
  const d = IDX_MAP[tile.axCorSag][2]
  let lo = m[12 + d]
  let hi = lo
  for (let i = 0; i < 3; i++) {
    const a = m[4 * i + d] * model.extentsMin[i]
    const b = m[4 * i + d] * model.extentsMax[i]
    lo += Math.min(a, b)
    hi += Math.max(a, b)
  }
  mnMM[2] = Math.min(mnMM[2], lo)
  mxMM[2] = Math.max(mxMM[2], hi)
}

/**
 * The mesh MVP for a 2D tile when `meshThicknessOn2D` is finite and positive:
 * a slab about the displayed voxel plane (oblique when the volume is), or a
 * world plane through the crosshair when no volume is loaded. Null otherwise:
 * meshes then use the tile MVP, and the slice hides what lies behind it.
 */
export function meshSlabMvp(
  model: NVModel,
  tile: SliceTile,
  mvp: mat4,
  clipSpaceZeroToOne: boolean,
): mat4 | null {
  const thickness = model.mesh.thicknessOn2D
  if (
    tile.axCorSag === NVConstants.SLICE_TYPE.RENDER ||
    !(thickness > 0 && Number.isFinite(thickness))
  ) {
    return null
  }
  if (tile.planeNormal && tile.planePoint) {
    return NVTransforms.slabMvp(
      mvp,
      tile.planeNormal,
      tile.planePoint,
      thickness,
      clipSpaceZeroToOne,
    )
  }
  const dim = NVConstants.sliceTypeDim(tile.axCorSag)
  const axis = [0, 0, 0]
  axis[dim] = 1
  const point = model.scene2mm(model.scene.crosshairPos)
  if (tile.sliceMM !== undefined) point[dim] = tile.sliceMM
  return NVTransforms.slabMvp(mvp, axis, point, thickness, clipSpaceZeroToOne)
}

/**
 * World-mm cylinder radius that makes the crosshair `ui.crosshairWidth` canvas
 * pixels thick on this tile.
 *
 * `crosshairWidth` is a screen weight, like every other piece of UI chrome, and
 * the mosaic cross-lines have always treated it that way. The 2D and 3D
 * crosshairs are world-space cylinders, so the value has to be converted with
 * the tile's own mm-per-pixel or the same setting comes out as a solid block on
 * a millimetre-wide microscopy volume and a hairline on a whole-body scan, and
 * grows as you zoom. Halved because the width is a diameter.
 *
 * Returns 0 for tiles that draw no crosshair (mosaic tiles, global3d tiles) and
 * for degenerate geometry, which callers can use to skip the draw.
 */
export function crosshairRadiusMM(model: NVModel, tile: SliceTile): number {
  const widthPx = model.ui.crosshairWidth
  if (!(widthPx > 0)) return 0
  const ltwh = tile.leftTopWidthHeight
  if (!ltwh) return 0
  let mmPerPixel = 0
  if (tile.axCorSag === NVConstants.SLICE_TYPE.RENDER) {
    mmPerPixel = NVTransforms.mmPerPixelRender(
      ltwh,
      model.furthestFromPivot,
      model.scene.scaleMultiplier,
    )
  } else if (tile.screen) {
    mmPerPixel = NVTransforms.mmPerPixel2D(
      tile.screen.mnMM,
      tile.screen.mxMM,
      ltwh,
      tilePanUV(tile, model.scene.pan2Dxyzmm),
      tile.clipRot,
    )
  }
  return (widthPx * mmPerPixel) / 2
}

const buildScreens = (
  extentsMin: vec3,
  extentsMax: vec3,
  orientation: SliceOrientationSettings,
): SliceTile[] => {
  const range = vec3.create()
  vec3.sub(range, extentsMax, extentsMin)
  return IDX_MAP.map((map, i) => {
    const mn = vec3.fromValues(
      extentsMin[map[0]],
      extentsMin[map[1]],
      extentsMin[map[2]],
    )
    const mx = vec3.fromValues(
      extentsMax[map[0]],
      extentsMax[map[1]],
      extentsMax[map[2]],
    )
    const fov = vec3.fromValues(range[map[0]], range[map[1]], range[map[2]])
    const axCorSag = i
    return {
      axCorSag,
      screen: { mnMM: mn, mxMM: mx, fovMM: fov },
      ...sliceRotation(axCorSag, orientation),
    }
  })
}

const buildEqualScreens = (
  extentsMin: vec3,
  extentsMax: vec3,
  orientation: SliceOrientationSettings,
  maxDim: number,
): SliceTile[] => {
  return IDX_MAP.map((map, i) => {
    const centerU = (extentsMin[map[0]] + extentsMax[map[0]]) / 2
    const centerV = (extentsMin[map[1]] + extentsMax[map[1]]) / 2
    const half = maxDim / 2
    const mn = vec3.fromValues(
      centerU - half,
      centerV - half,
      extentsMin[map[2]],
    )
    const mx = vec3.fromValues(
      centerU + half,
      centerV + half,
      extentsMax[map[2]],
    )
    const fov = vec3.fromValues(
      maxDim,
      maxDim,
      extentsMax[map[2]] - extentsMin[map[2]],
    )
    const axCorSag = i
    return {
      axCorSag,
      screen: { mnMM: mn, mxMM: mx, fovMM: fov },
      ...sliceRotation(axCorSag, orientation),
    }
  })
}

const cloneScreen = (s: ScreenInfo): ScreenInfo => ({
  mnMM: vec3.clone(s.mnMM),
  mxMM: vec3.clone(s.mxMM),
  fovMM: vec3.clone(s.fovMM),
})

/**
 * Widen the in-plane mm window about its own centre: scale and centre hold.
 *
 * `fovMM` deliberately keeps the DATA's span while `mnMM`/`mxMM` become the
 * ortho window (at zoom 1, within about a px of it on whole-px tiles). Chrome
 * that should size against the image rather than the empty margin (the scale
 * ruler) reads `fovMM`; anything projecting the window reads `mnMM`/`mxMM`.
 */
const fillScreen = (s: ScreenInfo, spans: [number, number]): ScreenInfo => {
  const out = cloneScreen(s)
  spans.forEach((span, i) => {
    const centre = (s.mnMM[i] + s.mxMM[i]) / 2
    out.mnMM[i] = centre - span / 2
    out.mxMM[i] = centre + span / 2
  })
  return out
}

// Tile mm dimensions (on-screen width x height) for an orientation
const tileDimsMM = (
  orient: number,
  range: vec3,
  isEqual: boolean,
  maxDim: number,
  rotation2D = 0,
): [number, number] => {
  if (isEqual) return [maxDim, maxDim]
  const [u, v] = IDX_MAP[orient]
  return screenWH([range[u], range[v]], rotation2D)
}

// ---------- Whole-pixel tiles ----------

/**
 * Round a rect by its edges, so neighbours keep sharing one. The nudge sends
 * both copies of a half-pixel edge the same way despite float noise.
 */
const snapRect = ([x, y, w, h]: number[]): number[] => {
  const [left, top, right, bottom] = [x, y, x + w, y + h].map((edge) =>
    Math.round(edge + 1e-6),
  )
  return [left, top, right - left, bottom - top]
}

/**
 * Move tiles to whole device pixels, where WebGL2 and WebGPU viewports agree,
 * resizing each mm window to match so every slice keeps the packed px/mm. An
 * edge that rounds inward hides up to half a px.
 */
function snapTiles(tiles: SliceTile[], rotation2D?: Rotation2D): SliceTile[] {
  for (const tile of tiles) {
    const packed = tile.leftTopWidthHeight as number[]
    const rect = snapRect(packed)
    tile.leftTopWidthHeight = rect
    const packedCell = growCells.get(tile)
    if (!tile.screen || !packedCell) continue
    const cell = snapRect(packedCell)
    growCells.set(tile, cell)
    for (const i of [0, 1]) {
      // A slice thinner than a px keeps one, or zooming could not grow it.
      // Take it from the free side, not from a neighbour.
      if (rect[i + 2] > 0 || !(packed[i + 2] > 0)) continue
      if (rect[i] > cell[i]) rect[i]--
      else if (cell[i + 2] === 0) continue
      rect[i + 2] = 1
    }
    if (!(rect[2] > 0 && rect[3] > 0)) continue
    const { mnMM, mxMM } = tile.screen
    const [u, v] = screenWH(
      [rect[2] / packed[2], rect[3] / packed[3]],
      rotation2D,
    )
    tile.screen = fillScreen(tile.screen, [
      (mxMM[0] - mnMM[0]) * u,
      (mxMM[1] - mnMM[1]) * v,
    ])
  }
  return tiles
}

// ---------- Zoom growth ----------

/**
 * Where a laid-out 2D tile may grow when zoomed: its rect extended to the pane
 * edges on its free sides, never into a neighbour. Kept beside the tiles, not
 * on them, so tiles handed out stay as they were.
 */
const growCells = new WeakMap<SliceTile, number[]>()

/** A grown tile's rect and in-plane window [u, v] at a zoom. */
type TileGeometry = { rect: number[]; mn: number[]; mx: number[] }

/**
 * Each grown-capable tile's geometry as a function of zoom, with the zoom it
 * was laid out at, so a tile from the last rendered layout can be re-derived
 * at another zoom ({@link tileAtZoom}).
 */
const zoomGeometry = new WeakMap<
  SliceTile,
  { zoom: number; at: (zoom: number) => TileGeometry }
>()

/**
 * Grow each 2D tile that has a cell as far as its zoomed slice reaches into
 * that cell, widening its mm window by the same pixels so the world-to-canvas
 * mapping is unchanged: nothing on screen moves, more of it shows. The rect
 * follows the zoom only (not the pan), so it holds still while panning; at
 * zoom <= 1 the slice fits its rect and nothing grows.
 */
function growZoomedTiles(
  tiles: SliceTile[],
  config: SliceLayoutConfig,
  clipRot: Rotation2D,
): void {
  const layoutZoom = config.zoom2D ?? 1
  const isWholePx = config.sliceType === NVConstants.SLICE_TYPE.MULTIPLANAR
  const orientation = orientationOf(config)
  for (const tile of tiles) {
    const cell = growCells.get(tile)
    const rect = tile.leftTopWidthHeight
    // A zero-size tile (a planar mesh) has no scale to grow by.
    if (!cell || !rect || !tile.screen || !(rect[2] > 0 && rect[3] > 0))
      continue
    const { mnMM, mxMM } = tile.screen
    // Clip units per mm read off the unzoomed MVP, so mirror, turn and flips
    // need no case analysis.
    const [mvp] = NVTransforms.calculateMvpMatrix2D(
      rect,
      Array.from(mnMM),
      Array.from(mxMM),
      tile.azimuth,
      tile.elevation,
      isSliceMirrored(tile.axCorSag, orientation),
      undefined,
      undefined,
      undefined,
      true,
      clipRot,
    )
    const axes = IDX_MAP[tile.axCorSag].slice(0, 2).map((worldAxis, i) => {
      const unit = vec4.create()
      unit[worldAxis] = 1
      const d = vec4.transformMat4(vec4.create(), unit, mvp)
      const isX = Math.abs(d[0]) > Math.abs(d[1])
      const clip = isX ? d[0] : d[1]
      return {
        lo: isX ? 0 : 1,
        // Clip +y is the screen top, so +x and +y grow toward opposite ends.
        isPlusHi: clip > 0 === isX,
        // px per mm before the zoom: clip space spans 2 across the tile
        pxPerMM: (Math.abs(clip) * rect[isX ? 2 : 3]) / 2,
        // The data (not fovMM, which equal-size pads)
        spanMM: Math.abs(
          config.extentsMax[worldAxis] - config.extentsMin[worldAxis],
        ),
        centreMM: (mnMM[i] + mxMM[i]) / 2,
        halfMM: Math.abs(mxMM[i] - mnMM[i]) / 2,
      }
    })
    if (!axes.every((a) => a.pxPerMM > 0 && Number.isFinite(a.pxPerMM)))
      continue
    const base = [...rect]
    const at = (zoom: number): TileGeometry => {
      const out: TileGeometry = { rect: [...base], mn: [], mx: [] }
      axes.forEach((a, i) => {
        const { lo } = a
        const centre = base[lo] + base[lo + 2] / 2
        const half = (a.spanMM * a.pxPerMM * zoom) / 2
        let start = Math.max(cell[lo], Math.min(base[lo], centre - half))
        let end = Math.min(
          cell[lo] + cell[lo + 2],
          Math.max(base[lo] + base[lo + 2], centre + half),
        )
        if (isWholePx) {
          start = Math.round(start)
          end = Math.round(end)
        }
        const growLo = base[lo] - start
        const growHi = end - base[lo] - base[lo + 2]
        const toPlus = a.isPlusHi ? growHi : growLo
        const toMinus = a.isPlusHi ? growLo : growHi
        // The stored window is pre-zoom: the MVP shrinks its half-span by
        // the zoom about a centre it does not scale.
        const shift = (toPlus - toMinus) / (2 * a.pxPerMM * zoom)
        const halfMM = a.halfMM + (toPlus + toMinus) / (2 * a.pxPerMM)
        out.mn[i] = a.centreMM + shift - halfMM
        out.mx[i] = a.centreMM + shift + halfMM
        out.rect[lo] = start
        out.rect[lo + 2] = end - start
      })
      return out
    }
    zoomGeometry.set(tile, { zoom: layoutZoom, at })
    if (!(layoutZoom > 1)) continue
    const grown = at(layoutZoom)
    tile.leftTopWidthHeight = grown.rect
    tile.screen = cloneScreen(tile.screen)
    for (let i = 0; i < 2; i++) {
      tile.screen.mnMM[i] = grown.mn[i]
      tile.screen.mxMM[i] = grown.mx[i]
    }
  }
}

/**
 * A rendered tile as it lays out at another 2D zoom: callers that change the
 * zoom act on the tiles of the last rendered layout, whose rect and window
 * depend on the zoom they were grown at. Tiles that do not grow come back
 * as they are.
 */
export function tileAtZoom(tile: SliceTile, zoom: number): SliceTile {
  const geometry = zoomGeometry.get(tile)
  const ltwh = tile.leftTopWidthHeight
  if (!geometry || !ltwh || !tile.screen || zoom === geometry.zoom) return tile
  const was = geometry.at(geometry.zoom)
  const now = geometry.at(zoom)
  const screen = cloneScreen(tile.screen)
  for (let i = 0; i < 2; i++) {
    screen.mnMM[i] = now.mn[i]
    screen.mxMM[i] = now.mx[i]
  }
  const derived: SliceTile = {
    ...tile,
    screen,
    // Keep the offset the pane origin added after layout
    leftTopWidthHeight: [
      now.rect[0] + ltwh[0] - was.rect[0],
      now.rect[1] + ltwh[1] - was.rect[1],
      now.rect[2],
      now.rect[3],
    ],
    mvpMatrix: undefined,
    planeNormal: undefined,
    planePoint: undefined,
  }
  zoomGeometry.set(derived, { zoom, at: geometry.at })
  return derived
}

// ---------- Pack helpers ----------

/** Cells for a packed row (axis 0) or column (1): each tile's own extent
 * along it, the end tiles out to the pane edge, and the whole pane across. */
function setCellsAlong(
  tiles: SliceTile[],
  canvasWH: number[],
  axis: 0 | 1,
): SliceTile[] {
  tiles.forEach((tile, i) => {
    const rect = tile.leftTopWidthHeight as number[]
    const start = i === 0 ? 0 : rect[axis]
    const end =
      i === tiles.length - 1 ? canvasWH[axis] : rect[axis] + rect[axis + 2]
    const cell = [0, 0, canvasWH[0], canvasWH[1]]
    cell[axis] = start
    cell[axis + 2] = end - start
    growCells.set(tile, cell)
  })
  return tiles
}

const packRow = (
  canvasWH: number[],
  tileMargin: number,
  sizes: { w: number; h: number }[],
  order: Array<Partial<SliceTile>> = [],
): SliceTile[] => {
  const totalW =
    sizes.reduce((s, t) => s + t.w, 0) + tileMargin * (sizes.length - 1)
  const maxH = Math.max(...sizes.map((t) => t.h))
  const baseX = (canvasWH[0] - totalW) / 2
  const baseY = (canvasWH[1] - maxH) / 2
  let x = baseX
  return sizes.map((t, i) => {
    const y = baseY + (maxH - t.h) / 2
    const rect = { leftTopWidthHeight: [x, y, t.w, t.h] }
    x += t.w + tileMargin
    return { ...rect, ...(order[i] ?? {}) } as SliceTile
  })
}

const packColumn = (
  canvasWH: number[],
  tileMargin: number,
  sizes: { w: number; h: number }[],
  order: Array<Partial<SliceTile>> = [],
): SliceTile[] => {
  const totalH =
    sizes.reduce((s, t) => s + t.h, 0) + tileMargin * (sizes.length - 1)
  const maxW = Math.max(...sizes.map((t) => t.w))
  const baseX = (canvasWH[0] - maxW) / 2
  const baseY = (canvasWH[1] - totalH) / 2
  let y = baseY
  return sizes.map((t, i) => {
    const x = baseX + (maxW - t.w) / 2
    const rect = { leftTopWidthHeight: [x, y, t.w, t.h] }
    y += t.h + tileMargin
    return { ...rect, ...(order[i] ?? {}) } as SliceTile
  })
}

// ---------- Mosaic ----------

function parseMosaicLayout(config: SliceLayoutConfig): SliceTile[] {
  const str = (config.sliceMosaicString ?? '').trim()
  if (!str) return []

  const { extentsMin, extentsMax, canvasWH } = config
  const orientation = orientationOf(config)
  const tileMargin = config.tileMargin ?? 0
  const isEqual = config.isMultiplanarEqualSize ?? false
  const isCenterMosaic = config.isCenterMosaic ?? true
  const globalCrossLines = config.isCrossLines ?? false
  // Mosaic render tiles keep the unflipped view: flips are 2D only.
  const renderOrientation = {
    ...orientation,
    isFlipped2DHorizontal: false,
    isFlipped2DVertical: false,
  }

  const range = vec3.create()
  vec3.sub(range, extentsMax, extentsMin)
  const maxDim = Math.max(range[0], range[1], range[2])

  const screens = isEqual
    ? buildEqualScreens(extentsMin, extentsMax, orientation, maxDim)
    : buildScreens(extentsMin, extentsMax, orientation)

  const tokens = str
    .replace(/;/g, ' ; ')
    .split(/\s+/)
    .filter((t) => t.length > 0)

  type TileDesc = {
    orient: number
    sliceMM: number
    isRender: boolean
    isCrossLines: boolean
    showLabels: boolean
    w: number
    h: number
  }

  // Collect slice mm positions for cross-lines
  const axialMM: number[] = []
  const coronalMM: number[] = []
  const sagittalMM: number[] = []

  const rows: TileDesc[][] = []
  let currentRow: TileDesc[] = []
  let orient = NVConstants.SLICE_TYPE.AXIAL as number
  let isRender = false
  let nextCrossLines = false
  let labelsOn = false

  for (const token of tokens) {
    const upper = token.toUpperCase()
    if (upper === 'A') {
      orient = NVConstants.SLICE_TYPE.AXIAL
      continue
    }
    if (upper === 'C') {
      orient = NVConstants.SLICE_TYPE.CORONAL
      continue
    }
    if (upper === 'S') {
      orient = NVConstants.SLICE_TYPE.SAGITTAL
      continue
    }
    if (upper === 'R') {
      isRender = true
      continue
    }
    if (upper === 'X') {
      nextCrossLines = true
      continue
    }
    if (upper === 'L') {
      labelsOn = true
      continue
    }
    if (upper === 'L-') {
      labelsOn = false
      continue
    }
    if (upper === ';') {
      if (currentRow.length > 0) rows.push(currentRow)
      currentRow = []
      continue
    }

    const mm = parseFloat(token)
    if (Number.isNaN(mm)) continue

    const [w, h] = tileDimsMM(
      orient,
      range,
      isEqual,
      maxDim,
      isRender ? 0 : config.rotation2D,
    )

    currentRow.push({
      orient,
      sliceMM: mm,
      isRender,
      isCrossLines: nextCrossLines || (globalCrossLines && isRender),
      showLabels: labelsOn,
      w,
      h,
    })

    if (!isRender) {
      if (orient === NVConstants.SLICE_TYPE.AXIAL) axialMM.push(mm)
      else if (orient === NVConstants.SLICE_TYPE.CORONAL) coronalMM.push(mm)
      else sagittalMM.push(mm)
    }

    nextCrossLines = false
    isRender = false
  }
  if (currentRow.length > 0) rows.push(currentRow)
  if (rows.length === 0) return []

  // Compute row content dimensions in mm (margins are pixel-space, kept separate)
  const rowContentWidths = rows.map((row) =>
    row.reduce((sum, t) => sum + t.w, 0),
  )
  const rowHeights = rows.map((row) => Math.max(...row.map((t) => t.h)))
  const totalContentH = rowHeights.reduce((s, h) => s + h, 0)

  if (totalContentH <= 0) return []

  // Compute zoom: subtract pixel margins from available canvas space first
  const vMarginsPx = tileMargin * Math.max(0, rows.length - 1)
  const zoomV = (canvasWH[1] - vMarginsPx) / totalContentH
  const zoomH = Math.min(
    ...rows.map((row, i) => {
      const hMarginsPx = tileMargin * Math.max(0, row.length - 1)
      return rowContentWidths[i] > 0
        ? (canvasWH[0] - hMarginsPx) / rowContentWidths[i]
        : Infinity
    }),
  )
  const zoom = Math.min(zoomH, zoomV)

  if (zoom <= 0) return []

  // Compute total pixel dimensions for centering
  const widestRowPx = Math.max(
    ...rows.map((row, i) => {
      const hMarginsPx = tileMargin * Math.max(0, row.length - 1)
      return rowContentWidths[i] * zoom + hMarginsPx
    }),
  )
  const totalHPx = totalContentH * zoom + vMarginsPx

  let marginLeft = 0
  let marginTop = 0
  if (isCenterMosaic) {
    marginLeft = (canvasWH[0] - widestRowPx) / 2
    marginTop = (canvasWH[1] - totalHPx) / 2
  }

  const tiles: SliceTile[] = []
  let y = 0

  for (let r = 0; r < rows.length; r++) {
    // Center each row horizontally
    const rowPx =
      rowContentWidths[r] * zoom + tileMargin * Math.max(0, rows[r].length - 1)
    let x = marginLeft + (widestRowPx - rowPx) / 2
    for (const desc of rows[r]) {
      const w = desc.w * zoom
      const h = desc.h * zoom
      const yOff = (rowHeights[r] * zoom - h) / 2

      const rot = sliceRotation(
        desc.orient,
        desc.isRender ? renderOrientation : orientation,
      )
      let azimuth = rot.azimuth
      if (desc.isRender && (desc.sliceMM < 0 || Object.is(desc.sliceMM, -0))) {
        azimuth += 180
      }

      const tile: SliceTile = {
        leftTopWidthHeight: [x, marginTop + y + yOff, w, h],
        axCorSag: desc.isRender ? NVConstants.SLICE_TYPE.RENDER : desc.orient,
        screen: cloneScreen(screens[desc.orient].screen as ScreenInfo),
        azimuth,
        elevation: rot.elevation,
        showLabels: desc.showLabels,
      }

      if (!desc.isRender) {
        tile.sliceMM = desc.sliceMM
      }

      if (desc.isRender) {
        tile.renderOrientation = desc.orient
        if (desc.isCrossLines) {
          tile.crossLines = {
            axialMM: [...axialMM],
            coronalMM: [...coronalMM],
            sagittalMM: [...sagittalMM],
          }
        }
      }

      tiles.push(tile)
      x += w + tileMargin
    }
    y += rowHeights[r] * zoom + tileMargin
  }

  return tiles
}

// ---------- Hero ----------

function heroLayout(config: SliceLayoutConfig): SliceTile[] {
  const { canvasWH, extentsMin, extentsMax } = config
  const orientation = orientationOf(config)
  const tileMargin = config.tileMargin ?? 0
  const heroFraction = config.heroImageFraction ?? 0
  const heroType = config.heroSliceType ?? NVConstants.SLICE_TYPE.RENDER
  const isEqual = config.isMultiplanarEqualSize ?? false

  const range = vec3.create()
  vec3.sub(range, extentsMax, extentsMin)
  const maxDim = Math.max(range[0], range[1], range[2])

  const screens = isEqual
    ? buildEqualScreens(extentsMin, extentsMax, orientation, maxDim)
    : buildScreens(extentsMin, extentsMax, orientation)

  const position = config.heroPosition ?? 'auto'
  const isLeft =
    position === 'auto'
      ? canvasWH[0] > canvasWH[1] &&
        config.multiplanarLayout !== NVConstants.MULTIPLANAR_TYPE.ROW
      : position === 'left'
  // The canvas axis that the hero and the slices share.
  const axis = isLeft ? 0 : 1
  const heroWH: [number, number] = [...canvasWH]
  heroWH[axis] *= heroFraction
  const [heroW, heroH] = heroWH
  const offset = heroWH[axis] + tileMargin
  const remainWH: [number, number] = [...canvasWH]
  remainWH[axis] -= offset

  // Build hero tile
  let heroTile: SliceTile
  // Anything but a single slice (RENDER, MULTIPLANAR) shows the render.
  if (!screens[heroType]) {
    heroTile = {
      axCorSag: NVConstants.SLICE_TYPE.RENDER,
      leftTopWidthHeight: [0, 0, heroW, heroH],
    }
  } else {
    const screen = screens[heroType]
    const fov = screen.screen?.fovMM
    if (!fov) {
      throw new Error('Missing fovMM for hero slice')
    }
    const [fw, fh] = screenWH(fov, config.rotation2D)
    const zoom = Math.min(heroW / fw, heroH / fh)
    const w = fw * zoom
    const h = fh * zoom
    heroTile = {
      axCorSag: heroType,
      screen: cloneScreen(screen.screen as ScreenInfo),
      azimuth: screen.azimuth,
      elevation: screen.elevation,
      leftTopWidthHeight: [(heroW - w) / 2, (heroH - h) / 2, w, h],
    }
    growCells.set(heroTile, [0, 0, heroW, heroH])
  }

  // Layout remaining A+C+S in reduced space
  const remaining = layoutMultiplanar({
    ...config,
    canvasWH: remainWH,
    heroImageFraction: 0,
    multiplanarShowRender: NVConstants.SHOW_RENDER.NEVER,
  })

  // Move the remaining tiles past the hero
  for (const tile of remaining) {
    if (tile.leftTopWidthHeight) {
      tile.leftTopWidthHeight[axis] += offset
    }
    const cell = growCells.get(tile)
    if (cell) cell[axis] += offset
  }

  return snapTiles([heroTile, ...remaining], config.rotation2D)
}

// ---------- Multiplanar ----------

type Candidate = { type: number; hasRender: boolean; zoom: number }

function layoutMultiplanar(config: SliceLayoutConfig): SliceTile[] {
  const { canvasWH, extentsMin, extentsMax } = config
  const orientation = orientationOf(config)
  const tileMargin = config.tileMargin ?? 0
  const multiplanarLayout =
    config.multiplanarLayout ?? NVConstants.MULTIPLANAR_TYPE.AUTO
  const multiplanarShowRender =
    config.multiplanarShowRender ?? NVConstants.SHOW_RENDER.AUTO
  const isEqual = config.isMultiplanarEqualSize ?? false

  const range = vec3.create()
  vec3.sub(range, extentsMax, extentsMin)
  const maxDim = Math.max(range[0], range[1], range[2])

  const screens = isEqual
    ? buildEqualScreens(extentsMin, extentsMax, orientation, maxDim)
    : buildScreens(extentsMin, extentsMax, orientation)

  const { rotation2D } = config
  const { AXIAL, CORONAL, SAGITTAL } = NVConstants.SLICE_TYPE
  const [wAx, hAx] = tileDimsMM(AXIAL, range, isEqual, maxDim, rotation2D)
  const [wCor, hCor] = tileDimsMM(CORONAL, range, isEqual, maxDim, rotation2D)
  const [wSag, hSag] = tileDimsMM(SAGITTAL, range, isEqual, maxDim, rotation2D)
  // Grid cells: coronal over axial on the left, sagittal top right. Unturned,
  // wAx === wCor and hCor === hSag; a quarter turn breaks both.
  const gridColW = Math.max(wAx, wCor)
  const gridRowH = Math.max(hCor, hSag)

  const rowZoom = Math.min(
    (canvasWH[0] - 2 * tileMargin) / (wAx + wCor + wSag),
    canvasWH[1] / Math.max(hAx, hCor, hSag),
  )
  const rowZoomR = Math.min(
    (canvasWH[0] - 3 * tileMargin) / (wAx + wCor + wSag + maxDim),
    canvasWH[1] / Math.max(hAx, hCor, hSag, maxDim),
  )
  const colZoom = Math.min(
    canvasWH[0] / Math.max(wAx, wCor, wSag),
    (canvasWH[1] - 2 * tileMargin) / (hAx + hCor + hSag),
  )
  const colZoomR = Math.min(
    canvasWH[0] / Math.max(wAx, wCor, wSag, maxDim),
    (canvasWH[1] - 3 * tileMargin) / (hAx + hCor + hSag + maxDim),
  )
  const gridZoom = Math.min(
    (canvasWH[0] - tileMargin) / (gridColW + wSag),
    (canvasWH[1] - tileMargin) / (hAx + gridRowH),
  )

  const candidates: Candidate[] = [
    { type: NVConstants.MULTIPLANAR_TYPE.ROW, hasRender: false, zoom: rowZoom },
    {
      type: NVConstants.MULTIPLANAR_TYPE.COLUMN,
      hasRender: false,
      zoom: colZoom,
    },
    {
      type: NVConstants.MULTIPLANAR_TYPE.GRID,
      hasRender: false,
      zoom: gridZoom,
    },
    { type: NVConstants.MULTIPLANAR_TYPE.ROW, hasRender: true, zoom: rowZoomR },
    {
      type: NVConstants.MULTIPLANAR_TYPE.COLUMN,
      hasRender: true,
      zoom: colZoomR,
    },
    {
      type: NVConstants.MULTIPLANAR_TYPE.GRID,
      hasRender: true,
      zoom: gridZoom,
    },
  ]

  const best =
    candidates
      .filter((c) => {
        if (
          multiplanarLayout !== NVConstants.MULTIPLANAR_TYPE.AUTO &&
          c.type !== multiplanarLayout
        )
          return false
        if (multiplanarShowRender === NVConstants.SHOW_RENDER.ALWAYS)
          return c.hasRender
        if (multiplanarShowRender === NVConstants.SHOW_RENDER.NEVER)
          return !c.hasRender
        if (
          c.hasRender &&
          multiplanarShowRender === NVConstants.SHOW_RENDER.AUTO
        ) {
          const base = candidates.find((x) => x.type === c.type && !x.hasRender)
          return !base || c.zoom >= base.zoom - 0.0001
        }
        return true
      })
      .sort((a, b) => {
        if (Math.abs(b.zoom - a.zoom) > 0.0001) return b.zoom - a.zoom
        return (b.hasRender ? 1 : 0) - (a.hasRender ? 1 : 0)
      })[0] || candidates[0]

  const [ax, cor, sag] = screens
  const ren: SliceTile = { axCorSag: NVConstants.SLICE_TYPE.RENDER }

  const z = best.zoom
  const sAxial = { w: wAx * z, h: hAx * z }
  const sCoronal = { w: wCor * z, h: hCor * z }
  const sSagittal = { w: wSag * z, h: hSag * z }
  const renderSize = maxDim * z

  if (best.type === NVConstants.MULTIPLANAR_TYPE.ROW) {
    const tiles = [sAxial, sCoronal, sSagittal]
    const views = [ax, cor, sag]
    if (best.hasRender) {
      tiles.push({ w: renderSize, h: renderSize })
      views.push(ren)
    }
    return setCellsAlong(
      packRow(canvasWH, tileMargin, tiles, views),
      canvasWH,
      0,
    )
  }

  if (best.type === NVConstants.MULTIPLANAR_TYPE.COLUMN) {
    const tiles = [sAxial, sCoronal, sSagittal]
    const views = [ax, cor, sag]
    if (best.hasRender) {
      tiles.push({ w: renderSize, h: renderSize })
      views.push(ren)
    }
    return setCellsAlong(
      packColumn(canvasWH, tileMargin, tiles, views),
      canvasWH,
      1,
    )
  }

  // GRID
  const gridRenderSize = Math.min(sSagittal.w, sAxial.h)
  const colW = gridColW * z
  const rowH = gridRowH * z
  const totalW = colW + sSagittal.w + tileMargin
  const totalH = sAxial.h + rowH + tileMargin
  const offX = (canvasWH[0] - totalW) / 2
  const offY = (canvasWH[1] - totalH) / 2
  const tiles = [
    { ...cor, leftTopWidthHeight: [offX, offY, sCoronal.w, sCoronal.h] },
    {
      ...ax,
      leftTopWidthHeight: [offX, offY + rowH + tileMargin, sAxial.w, sAxial.h],
    },
    {
      ...sag,
      leftTopWidthHeight: [
        offX + colW + tileMargin,
        offY,
        sSagittal.w,
        sSagittal.h,
      ],
    },
  ]
  // Quadrants out to the pane edges, split where the column and row meet.
  const splitX = offX + colW
  const splitY = offY + rowH
  const right = splitX + tileMargin
  const lower = splitY + tileMargin
  growCells.set(tiles[0], [0, 0, splitX, splitY])
  growCells.set(tiles[1], [0, lower, splitX, canvasWH[1] - lower])
  growCells.set(tiles[2], [right, 0, canvasWH[0] - right, splitY])
  if (best.hasRender) {
    tiles.push({
      ...ren,
      leftTopWidthHeight: [
        offX + colW + tileMargin,
        offY + rowH + tileMargin,
        gridRenderSize,
        gridRenderSize,
      ],
    })
  }
  return tiles
}

// ---------- Custom layout ----------

/**
 * Validate a custom layout: tile types, overlap and out-of-range positions.
 * @returns Object with `valid` flag and optional `error` message.
 */
export function validateCustomLayout(layout: CustomLayoutTile[]): {
  valid: boolean
  error?: string
} {
  const { AXIAL, CORONAL, SAGITTAL, RENDER } = NVConstants.SLICE_TYPE
  // Float slack: 0.1 + 0.2 is not 0.3, so abutting tiles would overlap.
  const EPS = 1e-4
  for (let i = 0; i < layout.length; i++) {
    if (
      !([AXIAL, CORONAL, SAGITTAL, RENDER] as number[]).includes(
        layout[i]?.sliceType,
      )
    )
      return {
        valid: false,
        error: `Custom layout tile ${i} has sliceType ${layout[i]?.sliceType}; use AXIAL, CORONAL, SAGITTAL or RENDER.`,
      }
    const pos = layout[i].position
    if (!Array.isArray(pos) || pos.length !== 4 || !pos.every(Number.isFinite))
      return {
        valid: false,
        error: `Custom layout tile ${i} position is not four finite numbers.`,
      }
    const [l, t, w, h] = pos
    if (w <= 0 || h <= 0) {
      return {
        valid: false,
        error: `Custom layout tile ${i} has non-positive size (${w}×${h}).`,
      }
    }
    if (l < 0 || t < 0 || l + w > 1 + EPS || t + h > 1 + EPS) {
      return {
        valid: false,
        error: `Custom layout tile ${i} exceeds normalized [0,1] bounds.`,
      }
    }
  }
  // Every tile is valid now, so positions can be compared.
  for (let i = 0; i < layout.length; i++) {
    const [l, t, w, h] = layout[i].position
    for (let j = i + 1; j < layout.length; j++) {
      const [l2, t2, w2, h2] = layout[j].position
      if (
        l + EPS < l2 + w2 &&
        l + w > l2 + EPS &&
        t + EPS < t2 + h2 &&
        t + h > t2 + EPS
      ) {
        return {
          valid: false,
          error: `Custom layout tile ${i} overlaps with tile ${j}.`,
        }
      }
    }
  }
  return { valid: true }
}

function buildCustomLayout(config: SliceLayoutConfig): SliceTile[] {
  const { canvasWH, extentsMin, extentsMax, customLayout } = config
  if (!customLayout || customLayout.length === 0) return []

  const orientation = orientationOf(config)
  const isEqual = config.isMultiplanarEqualSize ?? false

  const range = vec3.create()
  vec3.sub(range, extentsMax, extentsMin)
  const maxDim = Math.max(range[0], range[1], range[2])

  const screens = isEqual
    ? buildEqualScreens(extentsMin, extentsMax, orientation, maxDim)
    : buildScreens(extentsMin, extentsMax, orientation)

  const tiles: SliceTile[] = []
  for (const spec of customLayout) {
    const [left, top, width, height] = spec.position
    // Convert normalized position to pixel coordinates, clamped to canvas
    const px = left * canvasWH[0]
    const py = top * canvasWH[1]
    const pw = Math.min(width * canvasWH[0], canvasWH[0] - px)
    const ph = Math.min(height * canvasWH[1], canvasWH[1] - py)
    if (pw <= 0 || ph <= 0) continue

    if (spec.sliceType === NVConstants.SLICE_TYPE.RENDER) {
      tiles.push({
        leftTopWidthHeight: [px, py, pw, ph],
        axCorSag: NVConstants.SLICE_TYPE.RENDER,
      })
    } else {
      const idx = spec.sliceType // AXIAL=0, CORONAL=1, SAGITTAL=2
      const screen = screens[idx]
      if (!screen?.screen) continue
      // Fit the slice's mm aspect ratio within the available tile area
      const fov = screenWH(screen.screen.fovMM, config.rotation2D)
      const zoom = Math.min(pw / fov[0], ph / fov[1])
      // A zero in-plane span gives a zero or infinite fit scale: widening by
      // it puts NaN mm bounds in the projection, and 0 * Infinity is a NaN
      // rect. With no aspect to letterbox to, the tile takes the whole pane.
      const fit = Number.isFinite(zoom) && zoom > 0
      const fill = (spec.fill ?? false) && fit
      const letterbox = fit && !fill
      const fw = letterbox ? fov[0] * zoom : pw
      const fh = letterbox ? fov[1] * zoom : ph
      const rot = sliceRotation(idx, orientation)
      const tile: SliceTile = {
        leftTopWidthHeight: [px + (pw - fw) / 2, py + (ph - fh) / 2, fw, fh],
        axCorSag: idx,
        // Spans are stored PRE-zoom: calculateMvpMatrix2D divides by it (#68).
        screen: fill
          ? fillScreen(
              screen.screen,
              screenWH([fw / zoom, fh / zoom], config.rotation2D),
            )
          : cloneScreen(screen.screen),
        azimuth: rot.azimuth,
        elevation: rot.elevation,
      }
      if (spec.sliceMM !== undefined) {
        tile.sliceMM = spec.sliceMM
      }
      tiles.push(tile)
    }
  }
  return tiles
}

// ---------- Main entry point ----------

/** Width of the bounding box enclosing all laid-out tiles. */
function sliceBoundingWidth(tiles: SliceTile[]): number {
  let minL = Number.POSITIVE_INFINITY
  let maxR = Number.NEGATIVE_INFINITY
  for (const t of tiles) {
    const r = t.leftTopWidthHeight
    if (!r) continue
    minL = Math.min(minL, r[0])
    maxR = Math.max(maxR, r[0] + r[2])
  }
  if (!Number.isFinite(minL) || !Number.isFinite(maxR)) return 0
  return maxR - minL
}

/**
 * Lay out slices and let the graph reclaim horizontal slack. The graph reserves
 * a base width and the slices fill the rest; for a SINGLE-orientation view the
 * tile is often narrower than that area (a tall axial slice in a wide pane),
 * wasting space. In that case the slack is handed to the graph (which grows) and
 * the slices are re-laid into the reduced area so they sit flush.
 *
 * Restricted to single-orientation views (axial/coronal/sagittal, no
 * mosaic/custom layout) where the tile is one centered rect and re-layout is
 * stable; grids/mosaics can reflow when the width changes, so they keep the base
 * graph width. `config.canvasWH[0]` is the base slice-area width.
 */
export function fitSlicesAndGraph(
  config: SliceLayoutConfig,
  baseGraphWidth: number,
): { screenSlices: SliceTile[]; graphWidth: number } {
  const screenSlices = screenSlicesLayout(config)
  if (baseGraphWidth <= 0) return { screenSlices, graphWidth: 0 }
  // A filled single slice uses the slack itself, so the graph keeps base width.
  const single =
    (config.sliceType === NVConstants.SLICE_TYPE.AXIAL ||
      config.sliceType === NVConstants.SLICE_TYPE.CORONAL ||
      config.sliceType === NVConstants.SLICE_TYPE.SAGITTAL) &&
    !config.sliceMosaicString &&
    !(config.customLayout && config.customLayout.length > 0)
  if (!single) return { screenSlices, graphWidth: baseGraphWidth }
  const baseW = config.canvasWH[0]
  // Measured unzoomed, so the graph does not resize as the slice zooms.
  const usedW = sliceBoundingWidth(screenSlicesLayout({ ...config, zoom2D: 1 }))
  // Require meaningful slack (avoid churn from sub-pixel rounding).
  if (usedW <= 0 || usedW >= baseW - 1) {
    return { screenSlices, graphWidth: baseGraphWidth }
  }
  return {
    screenSlices: screenSlicesLayout({
      ...config,
      canvasWH: [usedW, config.canvasWH[1]],
    }),
    graphWidth: baseGraphWidth + (baseW - usedW),
  }
}

/**
 * Both renderers' slice-layout step. Emits no tiles when the spatial view is
 * hidden (signal-only scene, or `SLICE_TYPE.NONE`), so nothing spatial renders
 * and the graph has the area to itself. The model-to-config mapping lives here
 * and nowhere else: a flag threaded into one backend's copy is a parity break.
 *
 * @param paneWH - the slice area: canvas minus the legend, graph and colorbar
 */
export function fitSlicesFromModel(
  model: NVModel,
  paneWH: [number, number],
  baseGraphWidth: number,
  origin: [number, number] = [0, 0],
  useRenderTileForGraph = false,
): { screenSlices: SliceTile[]; graphWidth: number } {
  if (model.isSpatialViewHidden()) {
    return { screenSlices: [], graphWidth: baseGraphWidth }
  }
  // Only the extents differ from a world layout. They are the same box for
  // every plane, so tiles keep one scale.
  const frame = imageSpaceFrame(model)
  const { extentsMin, extentsMax } = frame
    ? {
        extentsMin: vec3.subtract(vec3.create(), frame.center, frame.halfSpan),
        extentsMax: vec3.add(vec3.create(), frame.center, frame.halfSpan),
      }
    : model
  const fit = fitSlicesAndGraph(
    {
      canvasWH: paneWH,
      sliceType: model.layout.sliceType,
      tileMargin: model.layout.margin,
      extentsMin,
      extentsMax,
      isRadiologicalConvention: model.layout.isRadiological,
      isSagittalNoseLeft: model.layout.isSagittalNoseLeft,
      rotation2D: model.layout.rotation2D,
      isFlipped2DHorizontal: model.layout.isFlipped2DHorizontal,
      isFlipped2DVertical: model.layout.isFlipped2DVertical,
      multiplanarLayout: model.layout.multiplanarType,
      multiplanarShowRender: useRenderTileForGraph
        ? NVConstants.SHOW_RENDER.ALWAYS
        : model.layout.showRender,
      sliceMosaicString: model.layout.mosaicString,
      heroImageFraction: model.layout.heroFraction,
      heroSliceType: model.layout.heroSliceType,
      heroPosition: model.layout.heroPosition,
      isMultiplanarEqualSize: model.layout.isEqualSize,
      isCrossLines: model.ui.isCrossLinesVisible,
      isCenterMosaic: model.layout.isMosaicCentered,
      isSingleViewFillCanvas: model.layout.isSingleViewFillCanvas,
      customLayout: model.layout.customLayout,
      zoom2D: model.scene.pan2Dxyzmm[3],
    },
    baseGraphWidth,
  )
  if (frame) {
    for (const tile of fit.screenSlices) {
      if (tile.axCorSag > NVConstants.SLICE_TYPE.SAGITTAL) continue
      tile.frame = frame
      fitSceneDepth(model, tile)
    }
  }
  if (origin[0] !== 0 || origin[1] !== 0) {
    for (const tile of fit.screenSlices) {
      const ltwh = tile.leftTopWidthHeight
      if (ltwh) {
        ltwh[0] += origin[0]
        ltwh[1] += origin[1]
      }
    }
  }
  return fit
}

/**
 * The part of a `width` x `height` view left by `layout.inset` ([left, top,
 * right, bottom] CSS px, times `dpr`): [x, y, width, height] in device px.
 * A non-finite or negative side counts as 0, and at least 1 px is left
 * (none on a 0 px canvas).
 */
export function insetRect(
  width: number,
  height: number,
  inset: ArrayLike<number>,
  dpr: number,
): [number, number, number, number] {
  const side = (i: number) => {
    const v = inset[i] * dpr
    return Number.isFinite(v) && v > 0 ? Math.round(v) : 0
  }
  const x = Math.max(0, Math.min(side(0), width - 1))
  const y = Math.max(0, Math.min(side(1), height - 1))
  return [
    x,
    y,
    Math.max(Math.min(1, width), width - x - side(2)),
    Math.max(Math.min(1, height), height - y - side(3)),
  ]
}

export function screenSlicesLayout(config: SliceLayoutConfig): SliceTile[] {
  const tiles = layoutTiles(config)
  const { clipRot } = slice2DTransform(orientationOf(config))
  if (clipRot)
    for (const t of tiles)
      if (t.axCorSag !== NVConstants.SLICE_TYPE.RENDER) t.clipRot = clipRot
  growZoomedTiles(tiles, config, clipRot)
  return tiles
}

function layoutTiles(config: SliceLayoutConfig): SliceTile[] {
  const { canvasWH, extentsMin, extentsMax } = config
  const sliceType = config.sliceType
  const orientation = orientationOf(config)
  const isEqual = config.isMultiplanarEqualSize ?? false
  const mosaic = config.sliceMosaicString ?? ''
  const heroFraction = config.heroImageFraction ?? 0

  // Custom layout overrides everything
  if (config.customLayout && config.customLayout.length > 0) {
    return buildCustomLayout(config)
  }

  // Mosaic overrides everything
  if (mosaic.trim().length > 0) {
    return parseMosaicLayout(config)
  }

  // Render-only
  if (sliceType === NVConstants.SLICE_TYPE.RENDER) {
    return [
      {
        leftTopWidthHeight: [0, 0, canvasWH[0], canvasWH[1]],
        axCorSag: sliceType,
      },
    ]
  }

  const range = vec3.create()
  vec3.sub(range, extentsMax, extentsMin)
  const maxDim = Math.max(range[0], range[1], range[2])

  const screens = isEqual
    ? buildEqualScreens(extentsMin, extentsMax, orientation, maxDim)
    : buildScreens(extentsMin, extentsMax, orientation)

  // Single slice
  if (sliceType !== NVConstants.SLICE_TYPE.MULTIPLANAR) {
    const idx = sliceType // AXIAL=0, CORONAL=1, SAGITTAL=2
    const fovMM = screens[idx].screen?.fovMM
    if (!fovMM) {
      throw new Error('Missing fovMM for slice')
    }
    const fov = screenWH(fovMM, config.rotation2D)
    const zoom = Math.min(canvasWH[0] / fov[0], canvasWH[1] / fov[1])
    // A zero in-plane span gives a zero or infinite fit scale: widening by it
    // puts NaN mm bounds in the projection, and 0 * Infinity is a NaN rect.
    // With no aspect to letterbox to, the tile takes the whole canvas.
    const fit = Number.isFinite(zoom) && zoom > 0
    const fill = (config.isSingleViewFillCanvas ?? true) && fit
    const letterbox = fit && !fill
    const w = letterbox ? fov[0] * zoom : canvasWH[0]
    const h = letterbox ? fov[1] * zoom : canvasWH[1]
    const single: SliceTile[] = [
      {
        ...screens[idx],
        // Spans are stored PRE-zoom: calculateMvpMatrix2D divides by it (#68).
        ...(fill && {
          screen: fillScreen(
            screens[idx].screen as ScreenInfo,
            screenWH([w / zoom, h / zoom], config.rotation2D),
          ),
        }),
        leftTopWidthHeight: [
          (canvasWH[0] - w) / 2,
          (canvasWH[1] - h) / 2,
          w,
          h,
        ],
      },
    ]
    if (letterbox) growCells.set(single[0], [0, 0, canvasWH[0], canvasWH[1]])
    return single
  }

  // Hero image (multiplanar with hero)
  if (heroFraction > 0 && heroFraction < 1) {
    return heroLayout(config)
  }

  // Standard multiplanar
  return snapTiles(layoutMultiplanar(config), config.rotation2D)
}

// ---------- Picking ----------

export function screenSlicePick(
  screenSlices: SliceTile[],
  model: NVModel,
  canvasX: number,
  canvasY: number,
  hit: ViewHitTest,
): [number, number, number] | null {
  const tile = screenSlices[hit.tileIndex]
  if (!tile || hit.isRender) return null
  const ltwh = tile.leftTopWidthHeight as number[]
  if (!model.tex2mm && model.meshes.length === 0) return null
  const nx = Math.max(0, Math.min(1, (canvasX - ltwh[0]) / ltwh[2]))
  const ny = Math.max(0, Math.min(1, (canvasY - ltwh[1]) / ltwh[3]))
  // Fast path: use cached MVP and plane from last render. A removed volume's
  // plane outlives it until the next one.
  if (model.tex2mm && tile.mvpMatrix && tile.planeNormal && tile.planePoint) {
    return NVTransforms.intersectPlane(
      nx,
      ny,
      tile.mvpMatrix,
      tile.planeNormal,
      tile.planePoint,
    )
  }
  // Fallback: recompute (first frame before cache is populated)
  if (!tile.screen) return null
  const [mvpMatrix] = sliceTileMatrices(model, tile, true)
  const sliceDim = NVConstants.sliceTypeDim(hit.sliceType)
  if (!model.tex2mm) {
    // Without a volume the slice is a world plane.
    const point = model.scene2mm(model.scene.crosshairPos)
    point[sliceDim] = tile.sliceMM ?? point[sliceDim]
    const normal = vec3.create()
    normal[sliceDim] = 1
    return NVTransforms.intersectPlane(nx, ny, mvpMatrix as mat4, normal, point)
  }
  const sliceFrac =
    tile.sliceMM !== undefined
      ? model.getSliceTexFracAtMM(sliceDim, tile.sliceMM)
      : model.getSliceTexFrac(sliceDim)
  return NVTransforms.intersectSlicePlane(
    nx,
    ny,
    mvpMatrix as mat4,
    model.tex2mm,
    hit.sliceType,
    sliceFrac,
  )
}

/**
 * `mm`, picked on a 2D tile, moved through-plane to the centre of the voxel
 * slice the tile shows: floor(frac * dim), as the renderer samples it.
 * Rounding the picked point instead flips at a voxel boundary: crosshair frac
 * 0.5 on an even dim picks 127.4999 in float32, a hidden slice. Only for a
 * tile that shows a voxel plane (image-aligned, or a volume on world axes):
 * a world plane through an oblique volume crosses voxel slices.
 */
export function snapToShownSlice(
  model: NVModel,
  tile: SliceTile | undefined,
  sliceType: number,
  mm: ArrayLike<number>,
): [number, number, number] {
  const vol = model.volumes[0]
  if (
    !vol?.matRAS ||
    !vol.dimsRAS ||
    !(tile?.frame || isMatRASAxisAligned(vol.matRAS))
  )
    return [mm[0], mm[1], mm[2]]
  const axis = NVConstants.sliceTypeDim(sliceType)
  const frac =
    tile?.sliceMM !== undefined
      ? model.getSliceTexFracAtMM(axis, tile.sliceMM)
      : model.getSliceTexFrac(axis)
  const dim = vol.dimsRAS[axis + 1]
  const slice = frac * dim
  // A mosaic tile can show a plane outside the volume: nothing to snap to. The
  // slack (voxels, so tight on 50000 slices) keeps a crosshair on a face snapped.
  if (slice < -0.01 || slice > dim + 0.01) return [mm[0], mm[1], mm[2]]
  const vox = NVTransforms.mm2vox(vol, mm, true)
  vox[axis] = Math.max(0, Math.min(dim - 1, Math.floor(slice)))
  const s = NVTransforms.vox2mm(null, [...vox], vol.matRAS)
  return [s[0], s[1], s[2]]
}

/** A world-mm point projected onto one slice tile, in canvas pixels. */
export type CanvasTilePoint = {
  /** Index into the frame's tile list (`screenSlices`) the point landed on. */
  tileIndex: number
  /** Canvas x in backing-store pixels (origin top-left). */
  x: number
  /** Canvas y in backing-store pixels (origin top-left, y down). */
  y: number
}

/**
 * Project a world-mm point onto the best-matching 2D slice tile.
 *
 * Candidate tiles are 2D slice tiles carrying the picking geometry cached
 * during render (`mvpMatrix`, `planeNormal`, `planePoint`,
 * `leftTopWidthHeight`); 3D render tiles are never candidates. Selection rule:
 * the tile whose slice plane passes nearest the point (perpendicular distance
 * in mm) wins; ties — e.g. a point on the crosshair, which lies on every plane
 * of a multiplanar layout — resolve to the lowest tile index. Returns null
 * when no candidate exists (before the first render, or a render-only layout).
 *
 * The returned x/y are canvas backing-store pixels and may fall outside the
 * tile's rect when the point is panned/zoomed out of view — callers doing
 * overlay drawing should clip to `leftTopWidthHeight` themselves.
 */
export function projectMMToNearestTile(
  screenSlices: readonly SliceTile[],
  mm: [number, number, number],
): CanvasTilePoint | null {
  let best: { tileIndex: number; mvp: mat4; ltwh: number[] } | null = null
  let bestDist = Infinity
  for (let i = 0; i < screenSlices.length; i++) {
    const tile = screenSlices[i]
    if (tile.axCorSag === NVConstants.SLICE_TYPE.RENDER) continue
    const { mvpMatrix, planeNormal, planePoint, leftTopWidthHeight } = tile
    if (!mvpMatrix || !planeNormal || !planePoint || !leftTopWidthHeight)
      continue
    const dist = Math.abs(
      planeNormal[0] * (mm[0] - planePoint[0]) +
        planeNormal[1] * (mm[1] - planePoint[1]) +
        planeNormal[2] * (mm[2] - planePoint[2]),
    )
    if (dist < bestDist) {
      bestDist = dist
      best = { tileIndex: i, mvp: mvpMatrix, ltwh: leftTopWidthHeight }
    }
  }
  if (!best) return null
  const [x, y] = projectMMToCanvas(mm, best.mvp, best.ltwh)
  return { tileIndex: best.tileIndex, x, y }
}

/**
 * Project a world-mm point onto the 3D render tile, in canvas backing-store
 * pixels (origin top-left, y down), through the MVP the renderer cached on its
 * last draw of that tile. The render camera may be perspective, so the clip
 * position is divided by w, unlike the orthographic slice projection in
 * `projectMMToCanvas`. Returns null before the render tile has been drawn, when
 * the layout has no render tile, or when the point is at or behind the camera.
 * The result may lie outside the tile's rect when the point is panned or
 * zoomed out of view; overlays clip to `leftTopWidthHeight` themselves.
 */
export function projectMMToRenderTile(
  screenSlices: readonly SliceTile[],
  mm: [number, number, number],
): [number, number] | null {
  const tile = screenSlices.find(
    (t) =>
      t.axCorSag === NVConstants.SLICE_TYPE.RENDER &&
      t.mvpMatrix &&
      t.leftTopWidthHeight,
  )
  const mvp = tile?.mvpMatrix
  const ltwh = tile?.leftTopWidthHeight
  if (!mvp || !ltwh) return null
  const clip = vec4.transformMat4(
    vec4.create(),
    vec4.fromValues(mm[0], mm[1], mm[2], 1),
    mvp,
  )
  const w = clip[3]
  if (!(w > 1e-6)) return null
  return [
    ltwh[0] + (clip[0] / w + 1) * 0.5 * ltwh[2],
    ltwh[1] + (1 - clip[1] / w) * 0.5 * ltwh[3],
  ]
}

// ---------- Visible window ----------

/**
 * A world-mm interval along one world axis.
 *
 * Closed at both ends: `maxMM` is the last millimetre visible, not one past it.
 * Worth stating because the neighbouring box types disagree -- `FocusBox` is
 * inclusive, `MultiLodBounds` is exclusive -- so a caller converting between
 * them cannot tell which this is from the shape alone.
 */
export type AxisWindowMM = { minMM: number; maxMM: number }

/**
 * The visible world-mm window on each world axis, indexed `[X, Y, Z]`.
 *
 * An axis is `null` when no tile shows a range along it -- either nothing is
 * laid out, or every tile that touches the axis has it as its depth axis.
 */
export type VisibleWindowMM = [
  AxisWindowMM | null,
  AxisWindowMM | null,
  AxisWindowMM | null,
]

/**
 * World-mm window a single 2D tile currently shows, per world axis.
 *
 * `screen.mnMM`/`mxMM` are the tile's ortho window before interaction and are
 * stored tile-local (`[u, v, depth]`), so this both applies the 2D pan/zoom the
 * way {@link NVTransforms.calculateMvpMatrix2D} does -- shrink about the window
 * centre by `zoom`, then shift by `-pan` -- and remaps the result back onto
 * world XYZ via {@link IDX_MAP}.
 *
 * Radiological convention is deliberately not a parameter: it negates both the
 * ortho bounds and `panU`, which mirrors what lands on the left of the screen
 * but leaves the world-mm interval identical.
 *
 * The window of an image-space tile is turned from the world axes, so this
 * returns the box around its corners on the displayed slice: it can cover more
 * than is on screen, never less.
 *
 * Only the two in-plane axes get a window. The depth axis is left `null`
 * because a slice tile shows a plane there, not a range; callers that want the
 * slice position already have it from `tile.sliceMM` or the crosshair.
 *
 * `global3d` tiles return null: their ortho window is in instance space and
 * would need the tile's position/scale/orientation applied before it means
 * anything in world mm. Returning the raw numbers would label instance-space
 * millimetres as world millimetres, which no caller can detect.
 *
 * @param tile - a 2D slice tile (returns null for render, global3d or non-orientation tiles)
 * @param pan2Dxyzmm - the scene's `[panX, panY, panZ, zoom]`
 * @returns per-world-axis windows, or null for a tile with no 2D world-mm ortho window
 */
export function tileVisibleWindowMM(
  tile: SliceTile,
  pan2Dxyzmm: ArrayLike<number> = [0, 0, 0, 1],
): VisibleWindowMM | null {
  const aligned = alignedWindow(tile, pan2Dxyzmm)
  if (!aligned || !tile.frame) return aligned
  // Corners of the window on the displayed slice, as a box on the world axes
  const [h, v, d] = IDX_MAP[tile.axCorSag]
  const [winH, winV] = [aligned[h], aligned[v]]
  const out: VisibleWindowMM = [null, null, null]
  if (!winH || !winV) return out
  const { toAligned, toWorld, center } = tile.frame
  const point = tile.planePoint ?? center
  const depth = vec3.transformMat4(vec3.create(), point, toAligned)[d]
  const corners = [winH.minMM, winH.maxMM].flatMap((mmH) =>
    [winV.minMM, winV.maxMM].map((mmV) => {
      const corner = vec3.create()
      corner[h] = mmH
      corner[v] = mmV
      corner[d] = depth
      return vec3.transformMat4(corner, corner, toWorld)
    }),
  )
  for (const axis of [h, v]) {
    const mm = corners.map((corner) => corner[axis])
    out[axis] = { minMM: Math.min(...mm), maxMM: Math.max(...mm) }
  }
  return out
}

/** The tile's window on its own axes: world axes, or aligned ones when framed. */
function alignedWindow(
  tile: SliceTile,
  pan2Dxyzmm: ArrayLike<number>,
): VisibleWindowMM | null {
  const map = IDX_MAP[tile.axCorSag]
  if (!map || !tile.screen || tile.space === 'global3d') return null
  const { mnMM, mxMM } = tile.screen
  const pan = tilePanUV(tile, pan2Dxyzmm)
  // A zero or non-finite zoom would blow the window up to infinity; treat it
  // the same 1:1 way the MVP does.
  const zoom = Number.isFinite(pan[2]) && pan[2] > 0 ? pan[2] : 1
  const out: VisibleWindowMM = [null, null, null]
  for (let i = 0; i < 2; i++) {
    const centre = (mnMM[i] + mxMM[i]) / 2 - pan[i]
    const half = Math.abs(mxMM[i] - mnMM[i]) / (2 * zoom)
    if (!Number.isFinite(centre) || !Number.isFinite(half)) continue
    out[map[i]] = { minMM: centre - half, maxMM: centre + half }
  }
  return out
}

/**
 * The pan that keeps a point visible in every 2D tile, for
 * pan-follows-crosshair. World tiles share the world axes and image-space
 * tiles the aligned ones; a grown tile widens one side only, so either way the
 * pan follows the windows' intersection.
 */
export function panToShow(
  tiles: SliceTile[],
  pan: ArrayLike<number>,
  pointMM: vec3,
): [number, number, number] {
  // The zoom may have changed since these tiles were laid out.
  tiles = tiles.map((tile) => tileAtZoom(tile, pan[3]))
  const framed = tiles.filter((tile) => tile.frame)
  if (framed.length === 0) {
    const window = everyTileWindowMM(tiles, pan)
    return NVTransforms.panFollowCrosshair2D(pan, pointMM, window)
  }
  const out: [number, number, number] = [pan[0], pan[1], pan[2]]
  // Every image-space tile shares one frame.
  const { toAligned, toWorld, halfSpan } = framed[0].frame as SliceFrame
  const window = everyTileWindowMM(framed, pan, alignedWindow)
  const point = vec3.transformMat4(vec3.create(), pointMM, toAligned)
  const next = NVTransforms.panFollowCrosshair2D(
    [0, 0, 0, pan[3]],
    point,
    window,
  )
  // Rounding alone must not change the pan, which would emit an event.
  // Scene units are not always mm, so this is relative to the volume's size
  // and to the point, as float32 error grows away from the origin.
  const reach = Math.max(...halfSpan, ...Array.from(point, Math.abs))
  if (Math.hypot(...next) < 1e-6 * reach) return out
  for (let r = 0; r < 3; r++) {
    out[r] +=
      toWorld[r] * next[0] + toWorld[4 + r] * next[1] + toWorld[8 + r] * next[2]
  }
  return out
}

/**
 * Union of every 2D tile's visible window, per world axis.
 *
 * The answer to "which world mm are on screen right now" for a whole layout:
 * a standard multiplanar returns all three axes, a sagittal-only layout returns
 * Y and Z with X `null`. The window is the ortho window, so it can reach past
 * the data -- a tile filling the canvas has margin around the volume, and
 * `isMultiplanarEqualSize` pads the short axes. Intersect with the volume
 * extents yourself if you want the visible part of the data rather than of the
 * world.
 *
 * A union is what a prefetcher wants: the mm a caller must have loaded to cover
 * everything on screen. It is NOT what "keep this point visible in every tile"
 * wants, which needs the intersection, {@link everyTileWindowMM}: zoomed tiles
 * grow on their free sides, so tiles sharing a world axis can show different
 * spans of it.
 *
 * Render and `global3d` tiles are skipped, for the reasons on
 * {@link tileVisibleWindowMM}.
 *
 * @param tiles - the laid-out screen slices
 * @param pan2Dxyzmm - the scene's `[panX, panY, panZ, zoom]`
 */
export function visibleWindowMM(
  tiles: SliceTile[],
  pan2Dxyzmm: ArrayLike<number> = [0, 0, 0, 1],
): VisibleWindowMM {
  const out: VisibleWindowMM = [null, null, null]
  for (const tile of tiles) {
    const windows = tileVisibleWindowMM(tile, pan2Dxyzmm)
    if (!windows) continue
    for (let axis = 0; axis < 3; axis++) {
      const win = windows[axis]
      if (!win) continue
      const prev = out[axis]
      out[axis] = prev
        ? {
            minMM: Math.min(prev.minMM, win.minMM),
            maxMM: Math.max(prev.maxMM, win.maxMM),
          }
        : win
    }
  }
  return out
}

/**
 * Intersection of every 2D tile's visible window, per world axis.
 *
 * The "keep this point visible in every tile" sibling of
 * {@link visibleWindowMM}: an axis's window is the tightest `[minMM, maxMM]`
 * every tile showing that axis agrees on, so a point inside it is on screen
 * in all of them. This is what a follow behaviour wants (pan-follows-crosshair
 * reduces over this), and it is the reduction the doc above asks such callers
 * to do rather than assume the union stays interchangeable.
 *
 * Same conventions as the union: the window is the ortho window (it can reach
 * past the data), the depth axis of a tile contributes nothing, and an axis no
 * tile shows is `null`. Two tiles whose windows do not overlap on an axis
 * leave that axis `null` too: no point is visible in both, so there is nothing
 * a caller could move to, and reporting the inverted interval would send a
 * follower chasing one edge and then the other.
 *
 * @param tiles - the rendered slice tiles (`view.screenSlices`)
 * @param pan2Dxyzmm - the scene's `[panX, panY, panZ, zoom]`
 * @returns per-world-axis windows common to every 2D tile
 */
export function everyTileWindowMM(
  tiles: SliceTile[],
  pan2Dxyzmm: ArrayLike<number> = [0, 0, 0, 1],
  windowOf: (
    tile: SliceTile,
    pan: ArrayLike<number>,
  ) => VisibleWindowMM | null = tileVisibleWindowMM,
): VisibleWindowMM {
  const out: VisibleWindowMM = [null, null, null]
  const empty = [false, false, false]
  for (const tile of tiles) {
    const windows = windowOf(tile, pan2Dxyzmm)
    if (!windows) continue
    for (let axis = 0; axis < 3; axis++) {
      const win = windows[axis]
      if (!win || empty[axis]) continue
      const prev = out[axis]
      const next = prev
        ? {
            minMM: Math.max(prev.minMM, win.minMM),
            maxMM: Math.min(prev.maxMM, win.maxMM),
          }
        : win
      if (next.minMM > next.maxMM) {
        empty[axis] = true
        out[axis] = null
      } else {
        out[axis] = next
      }
    }
  }
  return out
}

// ---------- Cross-lines ----------

export function buildCrossLines(
  tile: SliceTile,
  mvpMatrix: mat4,
  extentsMin: vec3,
  extentsMax: vec3,
  thickness: number,
  color: number[],
  lineFn: BuildLineFn,
  perAxisColors?: number[][],
): LineData[] {
  if (
    !tile.crossLines ||
    tile.renderOrientation === undefined ||
    !tile.leftTopWidthHeight
  )
    return []
  const orient = tile.renderOrientation
  const ltwh = tile.leftTopWidthHeight
  const lines: LineData[] = []
  // IDX_MAP[orient] = [uDim, vDim, depthDim]
  const [uDim, vDim, depthDim] = IDX_MAP[orient]
  const depthCenter = (extentsMin[depthDim] + extentsMax[depthDim]) / 2

  // Project a world mm point to canvas pixel coordinates via the tile's MVP
  const project = (x: number, y: number, z: number): [number, number] => {
    const clip = vec4.create()
    vec4.transformMat4(clip, vec4.fromValues(x, y, z, 1), mvpMatrix)
    return [
      ltwh[0] + (clip[0] + 1) * 0.5 * ltwh[2],
      ltwh[1] + (1 - clip[1]) * 0.5 * ltwh[3],
    ]
  }

  // Build a 3D point from swizzled U, V, depth values
  const makePoint = (
    u: number,
    v: number,
    d: number,
  ): [number, number, number] => {
    const p: [number, number, number] = [0, 0, 0]
    p[uDim] = u
    p[vDim] = v
    p[depthDim] = d
    return p
  }

  // Each cross-line set maps to a real mm dimension
  const sets = [
    { mmValues: tile.crossLines.axialMM, dim: 2 },
    { mmValues: tile.crossLines.coronalMM, dim: 1 },
    { mmValues: tile.crossLines.sagittalMM, dim: 0 },
  ]

  for (const { mmValues, dim } of sets) {
    if (dim === depthDim || mmValues.length === 0) continue
    for (const mm of mmValues) {
      if (dim === vDim) {
        // Horizontal line: span full U extent at this V position (extends along uDim)
        const [x1, y1] = project(
          ...makePoint(extentsMin[uDim], mm, depthCenter),
        )
        const [x2, y2] = project(
          ...makePoint(extentsMax[uDim], mm, depthCenter),
        )
        const lineColor = getAxisColor(uDim, color, perAxisColors)
        lines.push(lineFn(x1, y1, x2, y2, thickness, lineColor))
      } else if (dim === uDim) {
        // Vertical line: span full V extent at this U position (extends along vDim)
        const [x1, y1] = project(
          ...makePoint(mm, extentsMin[vDim], depthCenter),
        )
        const [x2, y2] = project(
          ...makePoint(mm, extentsMax[vDim], depthCenter),
        )
        const lineColor = getAxisColor(vDim, color, perAxisColors)
        lines.push(lineFn(x1, y1, x2, y2, thickness, lineColor))
      }
    }
  }
  return lines
}
