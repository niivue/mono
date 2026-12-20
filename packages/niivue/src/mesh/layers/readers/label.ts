import { lutrgba8 } from '@/cmap/NVCmaps'
import type { LayerReadResult } from '../types'

export const extensions = ['LABEL']

/**
 * Bind FreeSurfer ASCII labels into one label layer, like `mris_label2annot`:
 * label k (from 1) marks its vertices k, unlabelled vertices read 0
 * (transparent). A label file is a comment line, a vertex count, then one
 * `vertex x y z value` line per vertex. A vertex in several labels goes to
 * the highest value (a probability in unthresholded ex vivo labels), ties to
 * the later label. Labels take evenly spaced hues; hidden labels show the
 * mesh beneath rather than leaving a hole.
 */
export function readLabels(
  files: { buffer: ArrayBuffer; name: string }[],
  nVert: number,
): LayerReadResult {
  const values = new Float32Array(nVert)
  // Float64, so a stored value compares equal to the same value parsed again.
  const best = new Float64Array(nVert).fill(Number.NEGATIVE_INFINITY)
  const decoder = new TextDecoder()
  files.forEach(({ buffer }, k) => {
    const lines = decoder.decode(buffer).split('\n')
    // A missing count (an HTML error page, say) must not load as an empty region.
    if (!/^\s*\d+\s*$/.test(lines[1] ?? '')) {
      throw new Error('LABEL line 2 is not a vertex count')
    }
    const nLabel = parseInt(lines[1], 10)
    for (let i = 2; i < nLabel + 2; i++) {
      const fields = lines[i]?.trim().split(/\s+/) ?? []
      const vertex = parseInt(fields[0], 10)
      if (!(vertex >= 0 && vertex < nVert)) {
        throw new Error(
          `LABEL line ${i + 1} names vertex ${vertex}, but the mesh has ${nVert}`,
        )
      }
      const value = parseFloat(fields[4]) || 0
      if (value >= best[vertex]) {
        best[vertex] = value
        values[vertex] = k + 1
      }
    }
  })
  // Row 0 (unlabelled) stays transparent. The hue wheel wraps, so n labels
  // step 1/n round it.
  const n = files.length
  const hsv = lutrgba8('hsv')
  const lut = new Uint8ClampedArray(4 * (n + 1))
  for (let k = 1; k <= n; k++) {
    const h = 4 * Math.floor(((k - 1) * 256) / n)
    lut.set([hsv[h], hsv[h + 1], hsv[h + 2], 255], 4 * k)
  }
  const labels = [
    '',
    ...files.map(({ name }) =>
      name.replace(/^.*[\\/]/, '').replace(/^[lr]h\.|\.label$/gi, ''),
    ),
  ]
  const colormapLabel = { lut, min: 0, max: n, labels }
  return { values, nFrame4D: 1, colormapLabel, isHiddenLabelCulled: false }
}

/** A single FreeSurfer label: one region of a label layer. */
export function read(
  buffer: ArrayBuffer,
  nVert: number,
  name: string,
): LayerReadResult {
  return readLabels([{ buffer, name }], nVert)
}
