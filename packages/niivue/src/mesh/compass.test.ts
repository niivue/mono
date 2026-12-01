import { expect, test } from 'bun:test'
import { createCompass } from './compass'
import { BYTES_PER_VERTEX } from './vertexFormat'

// Overlapping faces in one plane are blended twice where the slice hides them
test('letter pieces do not overlap', () => {
  const data = new Float32Array(createCompass())
  const stride = BYTES_PER_VERTEX / 4
  for (const [axis, sign, height] of [
    ...[0, 1, 2].flatMap((a) => [
      [a, 1, 1.33],
      [a, -1, 1.33],
    ]),
    [2, 1, 1.31], // the S's dark edge
  ]) {
    const tops: number[][][] = []
    for (let v = 0; v < data.length; v += 3 * stride) {
      const tri = [0, 1, 2].map((k) => v + k * stride)
      if (tri.some((o) => Math.abs(sign * data[o + axis] - height) > 1e-5))
        continue
      tops.push(
        tri.map((o) => [
          data[o + ((axis + 1) % 3)],
          data[o + ((axis + 2) % 3)],
        ]),
      )
    }
    let covered = 0
    for (let x = -0.6; x < 0.6; x += 0.0131) {
      for (let y = -0.6; y < 0.6; y += 0.0137) {
        const hits = tops.filter((t) => {
          const sides = [0, 1, 2].map((i) => {
            const [a, b] = [t[i], t[(i + 1) % 3]]
            return (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) > 0
          })
          return sides[0] === sides[1] && sides[1] === sides[2]
        }).length
        expect(hits).toBeLessThan(2)
        covered += hits
      }
    }
    expect(covered).toBeGreaterThan(500)
  }
})
