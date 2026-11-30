import type { SliceFrame } from '@/math/sliceFrame'
import type { OrientationTextPosition } from '@/NVTypes'
import {
  isSliceMirrored,
  type SliceOrientationSettings,
  slice2DTransform,
  tileAxisDirections,
} from './NVSliceLayout'

// A world axis gets a letter when the direction leans at least 10 degrees to it
const MIN_LEAN = Math.sin((10 * Math.PI) / 180)

/** Letters for a world direction, nearest axis first (`A`, or `AI` when tilted). */
function directionLetters(direction: ArrayLike<number>): string {
  const length = Math.hypot(direction[0], direction[1], direction[2])
  return ['RL', 'AP', 'SI']
    .map((pair, i) => ({
      letter: pair[direction[i] < 0 ? 1 : 0],
      lean: Math.abs(direction[i]) / length,
    }))
    .sort((a, b) => b.lean - a.lean)
    .filter((axis, i) => i === 0 || axis.lean >= MIN_LEAN)
    .map((axis) => axis.letter)
    .join('')
}

/**
 * The anatomical direction at each edge of a 2D slice tile, as the letters the
 * orientation text draws (`L`/`R`, `A`/`P`, `S`/`I`). A tilted image-space tile
 * can have more than one letter at an edge, such as `AI`.
 */
export type SliceEdgeLabels = {
  left: string
  right: string
  top: string
  bottom: string
}

/**
 * Which anatomical direction lies at each edge of a 2D slice tile.
 *
 * Shared by both backends so the letters cannot drift from the geometry: the
 * horizontal pair follows {@link isSliceMirrored} (radiological puts the
 * subject's right on the left of the screen), then all four turn clockwise
 * with the tile's `clipRot` ({@link slice2DTransform}). Returns null for tiles
 * that are not a 2D slice (render tiles).
 *
 * The backends draw `left` and `top` (see {@link orientationTextPlacements});
 * `right` and `bottom` are here so other text can use the same source of truth.
 */
export function sliceEdgeLabels(
  axCorSag: number,
  layout: SliceOrientationSettings,
  frame?: SliceFrame,
): SliceEdgeLabels | null {
  // [-U, +U, +V, -V] letters: left, right, top, bottom when unmirrored
  const letters = frame
    ? tileAxisDirections(axCorSag, frame).map(directionLetters)
    : [
        ['L', 'R', 'A', 'P'],
        ['L', 'R', 'S', 'I'],
        ['P', 'A', 'S', 'I'],
      ][axCorSag]
  if (!letters) return null
  const [lo, hi, top, bottom] = letters
  const mirrored = isSliceMirrored(axCorSag, layout)
  // Clockwise order: top, right, bottom, left; a quarter turn shifts by one.
  const ring = [top, mirrored ? lo : hi, bottom, mirrored ? hi : lo]
  const k = slice2DTransform(layout).clipRot / 90
  const at = (edge: number) => ring[(edge - k + 4) % 4]
  return { top: at(0), right: at(1), bottom: at(2), left: at(3) }
}

/** One orientation label to draw: its text, anchor point and anchor. */
export type OrientationTextPlacement = {
  text: string
  /** Canvas x of the anchor point, in pixels. */
  x: number
  /** Canvas y of the anchor point, in pixels (down from the top). */
  y: number
  /** 0 aligns the text's left edge with `x`, 0.5 centres it, 1 its right edge. */
  anchorX: number
  /** 0 hangs the text below `y`, 0.5 centres it, 1 sits it above. */
  anchorY: number
}

/**
 * Where the orientation text of one 2D tile goes, for both backends.
 *
 * - `'edges'`: the left letter at the middle of the left edge and the top
 *   letter at the middle of the top edge.
 * - `'corner'`: one label, the left letter then the top letter (`RS` for a
 *   radiological coronal tile, `AS` for a nose-left sagittal one), hanging
 *   from the tile's top-left corner, as the old package's
 *   `isCornerOrientationText` drew it.
 *
 * `ltwh` is the tile rectangle in canvas pixels (left, top, width, height) and
 * `margin` the gap kept from the tile's edges. Returns no labels for tiles that
 * are not a 2D slice. Whether to draw at all (`isOrientationTextVisible`, the
 * mosaic `L` tag) is the caller's decision.
 */
export function orientationTextPlacements(
  axCorSag: number,
  layout: SliceOrientationSettings,
  position: OrientationTextPosition,
  ltwh: ArrayLike<number>,
  margin = 4,
  frame?: SliceFrame,
): OrientationTextPlacement[] {
  const edges = sliceEdgeLabels(axCorSag, layout, frame)
  if (!edges) return []
  const [left, top, width, height] = [ltwh[0], ltwh[1], ltwh[2], ltwh[3]]
  if (position === 'corner') {
    return [
      {
        // A space keeps letter groups apart: `AI SA`, not `AISA`
        text:
          edges.left.length + edges.top.length > 2
            ? `${edges.left} ${edges.top}`
            : edges.left + edges.top,
        x: left + margin,
        y: top + margin,
        anchorX: 0,
        anchorY: 0,
      },
    ]
  }
  return [
    {
      text: edges.left,
      x: left + margin,
      y: top + height / 2,
      anchorX: 0,
      anchorY: 0.5,
    },
    {
      text: edges.top,
      x: left + width / 2,
      y: top + margin,
      anchorX: 0.5,
      anchorY: 0,
    },
  ]
}
