import { lutrgba8 } from '@/cmap/NVCmaps'
import type { LayerReadResult } from '../types'

export const extensions = ['LABEL']

type Label = { vertices: Uint32Array; stats: Float64Array }

/**
 * Parse a FreeSurfer ASCII label: a comment line, a vertex count, then one
 * `vertex x y z value` line per vertex. Values stay Float64, so a stored
 * value compares equal to the same value parsed again.
 */
function parseLabel(text: string, nVert: number): Label {
  const lines = text.split('\n')
  // A missing count (an HTML error page, say) must not load as an empty region.
  if (!/^\s*\d+\s*$/.test(lines[1])) {
    throw new Error('LABEL line 2 is not a vertex count')
  }
  const nLabel = parseInt(lines[1], 10)
  // A corrupt count must not drive the allocations below.
  if (nLabel > lines.length - 2) {
    throw new Error(
      `LABEL lists ${nLabel} vertices in ${lines.length - 2} lines`,
    )
  }
  const vertices = new Uint32Array(nLabel)
  const stats = new Float64Array(nLabel)
  for (let i = 0; i < nLabel; i++) {
    const fields = lines[i + 2].trim().split(/\s+/)
    // Number, not parseInt: '1junk' must not paint vertex 1.
    const vertex = Number(fields[0])
    if (!(Number.isInteger(vertex) && vertex >= 0 && vertex < nVert)) {
      throw new Error(
        `LABEL line ${i + 3} names vertex ${vertex}, but the mesh has ${nVert}`,
      )
    }
    vertices[i] = vertex
    // A missing or infinite value would window the map to [Infinity, Infinity].
    const stat = Number(fields[4] ?? Number.NaN)
    if (!Number.isFinite(stat)) {
      throw new Error(`LABEL line ${i + 3} has no finite value`)
    }
    stats[i] = stat
  }
  return { vertices, stats }
}

/**
 * Bind labels into one label layer, like `mris_label2annot`: label k (from
 * 1) marks its vertices k, unlabelled vertices read 0 (transparent). A vertex
 * in several labels goes to the highest value, ties to the later label.
 * Labels take evenly spaced hues; hidden labels show the mesh beneath rather
 * than leaving a hole.
 */
function bindLabels(
  labels: Label[],
  names: string[],
  nVert: number,
): LayerReadResult {
  const values = new Float32Array(nVert)
  const best = new Float64Array(nVert).fill(Number.NEGATIVE_INFINITY)
  labels.forEach(({ vertices, stats }, k) => {
    for (let i = 0; i < vertices.length; i++) {
      const vertex = vertices[i]
      if (stats[i] >= best[vertex]) {
        best[vertex] = stats[i]
        values[vertex] = k + 1
      }
    }
  })
  // Row 0 (unlabelled) stays transparent. The hue wheel wraps, so n labels
  // step 1/n round it.
  const n = labels.length
  const hsv = lutrgba8('hsv')
  const lut = new Uint8ClampedArray(4 * (n + 1))
  for (let k = 1; k <= n; k++) {
    const h = 4 * Math.floor(((k - 1) * 256) / n)
    lut.set([hsv[h], hsv[h + 1], hsv[h + 2], 255], 4 * k)
  }
  const legend = [
    '',
    ...names.map((name) =>
      name
        .replace(/^.*[\\/]/, '')
        .replace(/^[lr]h\.|(\.thresh)?\.label$/gi, ''),
    ),
  ]
  const colormapLabel = { lut, min: 0, max: n, labels: legend }
  return { values, nFrame4D: 1, colormapLabel, isHiddenLabelCulled: false }
}

/** FreeSurfer labels bound into one label layer (see bindLabels). */
export function readLabels(
  files: { buffer: ArrayBuffer; name: string }[],
  nVert: number,
): LayerReadResult {
  const decoder = new TextDecoder()
  return bindLabels(
    files.map(({ buffer, name }) => {
      // In a list, say which file is bad.
      try {
        return parseLabel(decoder.decode(buffer), nVert)
      } catch (e) {
        throw new Error(`${name}: ${(e as Error).message}`)
      }
    }),
    files.map(({ name }) => name),
    nVert,
  )
}

/**
 * A single FreeSurfer label. With values (the probabilities of an
 * unthresholded ex vivo label, say) it is a statistical map: listed vertices
 * take their value, all others 0, windowed just below their magnitudes so
 * only the label draws (negative values in a second colormap). With all
 * values 0 it is one region of a label layer.
 */
export function read(
  buffer: ArrayBuffer,
  nVert: number,
  name: string,
): LayerReadResult {
  const label = parseLabel(new TextDecoder().decode(buffer), nVert)
  let lo = Number.POSITIVE_INFINITY
  let hi = 0
  let isSigned = false
  for (const stat of label.stats) {
    const magnitude = Math.abs(stat)
    if (magnitude === 0) continue
    lo = Math.min(lo, magnitude)
    hi = Math.max(hi, magnitude)
    if (stat < 0) isSigned = true
  }
  if (hi === 0) return bindLabels([label], [name], nVert)
  const values = new Float32Array(nVert)
  for (let i = 0; i < label.vertices.length; i++) {
    values[label.vertices[i]] = label.stats[i]
  }
  // Half the smallest magnitude: the unlisted 0s fall below it, and every
  // label value, even a constant map's, stays above it.
  return {
    values,
    nFrame4D: 1,
    calMin: lo / 2,
    calMax: hi,
    colormapNegative: isSigned ? 'winter' : undefined,
  }
}
