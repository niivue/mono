import { vec3 } from 'gl-matrix'
import { createSphere } from './NVShapes'
import { packColor, packVertices } from './vertexFormat'

/** Outer radius of the rings; the sphere's is 1. */
export const RING_RADIUS = 1.35
const RING_HALF_WIDTH = 0.035
const RING_STEPS = 64
const RING_COLOR = packColor([0.95, 0.55, 0.1, 1])
/** Above the rings at the S's sides (1.30). They show through at its center (1.35). */
const LETTER_HEIGHT = 1.33

type Triple = [number, number, number]

// Letters, seen from outside, as convex counterclockwise pieces. Pieces touch
// but never overlap: where their faces lie in one plane, the faint pass would
// blend both.
const X = 0.26
const Y = 0.42
const HALF = 0.095
const TOP = Y + HALF
const SIDE = X + HALF
const INNER = X - HALF
const A_SIDE = 0.4

const box = (x0: number, y0: number, x1: number, y1: number) => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
]
const STEM = box(-SIDE, -TOP, -INNER, TOP)
const P = [
  STEM,
  box(-INNER, Y - HALF, INNER, TOP),
  box(-INNER, -HALF, INNER, HALF),
  box(INNER, -HALF, SIDE, TOP),
]
const sPieces = (half: number) => [
  ...[-Y, 0, Y].map((y) => box(-X - half, y - half, X + half, y + half)),
  box(-X - half, half, half - X, Y - half),
  box(X - half, half - Y, X + half, -half),
]
// In the orientation cube's face colors
const LETTERS: { n: Triple; rgb: Triple; pieces: number[][][] }[] = [
  {
    n: [1, 0, 0],
    rgb: [0, 0.5, 0],
    pieces: [
      ...P,
      [
        [SIDE - 0.21, -TOP],
        [SIDE, -TOP],
        [0.167, -HALF],
        [-0.043, -HALF],
      ],
    ],
  },
  {
    n: [-1, 0, 0],
    rgb: [0.64, 0, 0],
    pieces: [STEM, box(-INNER, -TOP, SIDE, HALF - Y)],
  },
  {
    n: [0, 1, 0],
    rgb: [0.42, 0, 0.42],
    pieces: [
      [
        [-A_SIDE, -TOP],
        [0.2 - A_SIDE, -TOP],
        [0, TOP / 3],
        [0, TOP],
        [-0.1, TOP],
      ],
      [
        [A_SIDE - 0.2, -TOP],
        [A_SIDE, -TOP],
        [0.1, TOP],
        [0, TOP],
        [0, TOP / 3],
      ],
      [
        [-0.143, -0.32],
        [0.143, -0.32],
        [0.102, -0.18],
        [-0.102, -0.18],
      ],
    ],
  },
  { n: [0, -1, 0], rgb: [0, 0, 0.74], pieces: P },
  { n: [0, 0, 1], rgb: [0.8, 0.8, 0.8], pieces: sPieces(HALF) },
  {
    n: [0, 0, -1],
    rgb: [0.28, 0.28, 0.28],
    pieces: [box(-HALF, -TOP, HALF, TOP)],
  },
]

/**
 * A ball compass: a white sphere on the world axes (+x R, +y A, +z S), with a
 * raised letter at each end and a ring in each world plane. Unindexed triangles.
 */
export function createCompass(): ArrayBuffer {
  const positions: number[] = []
  const normals: number[] = []
  const colors: number[] = []
  const add = (p: number[], n: number[], color: number) => {
    positions.push(...p)
    normals.push(...n)
    colors.push(color)
  }
  // A convex face
  const face = (q: number[][], n: number[][], color: number) => {
    for (let k = 2; k < q.length; k++)
      for (const i of [0, k - 1, k]) add(q[i], n[i], color)
  }

  const sphere = createSphere([0, 0, 0], 1, [1, 1, 1, 1], 3)
  for (const i of sphere.indices) {
    const p = sphere.positions.slice(3 * i, 3 * i + 3)
    add(p, p, sphere.rgba32)
  }

  for (const { n, rgb, pieces } of LETTERS) {
    const up: Triple = n[2] === 0 ? [0, 0, 1] : [0, 1, 0]
    const right = vec3.cross([0, 0, 0], up, n)
    const at = ([x, y]: number[], height: number) =>
      n.map((v, i) => right[i] * x + up[i] * y + v * height)
    const block = (q: number[][], height: number, color: number) => {
      const top = q.map((c) => at(c, height))
      // Inside the sphere, so no gap shows below the letter
      const base = q.map((c) => at(c, 0.5))
      face(
        top,
        q.map(() => n),
        color,
      )
      for (let i = 0; i < q.length; i++) {
        const j = (i + 1) % q.length
        const [dx, dy] = [q[j][0] - q[i][0], q[j][1] - q[i][1]]
        const length = Math.hypot(dx, dy)
        const out = at([dy / length, -dx / length], 0)
        face([base[i], base[j], top[j], top[i]], [out, out, out, out], color)
      }
    }
    for (const q of pieces) block(q, LETTER_HEIGHT, packColor([...rgb, 1]))
    // The pale S needs a dark edge on a white sphere
    if (n[2] === 1) {
      const dark = packColor([0.1, 0.1, 0.1, 1])
      for (const q of sPieces(HALF + 0.06)) block(q, LETTER_HEIGHT - 0.02, dark)
    }
  }

  for (let axis = 0; axis < 3; axis++) {
    const at = (step: number, radius: number, height: number) => {
      const angle = (2 * Math.PI * step) / RING_STEPS
      const p = [0, 0, 0]
      p[axis] = height
      p[(axis + 1) % 3] = radius * Math.cos(angle)
      p[(axis + 2) % 3] = radius * Math.sin(angle)
      return p
    }
    for (let i = 0; i < RING_STEPS; i++) {
      for (const h of [-RING_HALF_WIDTH, RING_HALF_WIDTH]) {
        const n = at(0, 0, Math.sign(h))
        face(
          [
            at(i, 0.98, h),
            at(i + 1, 0.98, h),
            at(i + 1, RING_RADIUS, h),
            at(i, RING_RADIUS, h),
          ],
          [n, n, n, n],
          RING_COLOR,
        )
      }
      const [n0, n1] = [at(i, 1, 0), at(i + 1, 1, 0)]
      face(
        [
          at(i, RING_RADIUS, -RING_HALF_WIDTH),
          at(i + 1, RING_RADIUS, -RING_HALF_WIDTH),
          at(i + 1, RING_RADIUS, RING_HALF_WIDTH),
          at(i, RING_RADIUS, RING_HALF_WIDTH),
        ],
        [n0, n1, n1, n0],
        RING_COLOR,
      )
    }
  }
  return packVertices(positions, normals, colors)
}
