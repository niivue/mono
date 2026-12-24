import { readColorTable, TAG_COLOR_TABLE } from '@/cmap/colorTable'
import { makeLabelLut } from '@/cmap/NVCmaps'
import { log } from '@/logger'
import type { LayerReadResult } from '../types'

export const extensions = ['ANNOT']

/**
 * Read a FreeSurfer annotation (`.annot`, big-endian): each vertex's packed
 * RGB label, then a colour table naming each structure. Values become the
 * table index of each vertex's structure, with the table as the label
 * colormap, as NiiVue 0.x's `readANNOT` did. A file without the colour table
 * is refused: its packed colours alone name no structures.
 */
export function read(buffer: ArrayBuffer, nVert: number): LayerReadResult {
  const view = new DataView(buffer)
  const nVertex = view.getUint32(0, false)
  if (nVertex !== nVert) {
    throw new Error(`ANNOT has ${nVertex} vertices but the mesh has ${nVert}`)
  }
  if (buffer.byteLength < 4 + 8 * nVertex) {
    throw new Error('ANNOT file smaller than its vertex count')
  }
  // Vertex index, packed colour pairs.
  const rgb = new Uint32Array(nVertex)
  let pos = 4
  for (let i = 0; i < nVertex; i++, pos += 8) {
    rgb[view.getUint32(pos, false)] = view.getUint32(pos + 4, false)
  }
  const isTable =
    pos + 4 <= buffer.byteLength &&
    view.getInt32(pos, false) === TAG_COLOR_TABLE
  const table = isTable ? readColorTable(view, pos + 4) : null
  if (!table) throw new Error('ANNOT has no readable colour table')
  // Every ID below the span has a row: a vertex value is a table index.
  const zeros = () => Array<number>(table.span).fill(0)
  const cm = {
    R: zeros(),
    G: zeros(),
    B: zeros(),
    A: zeros(),
    I: zeros().map((_, i) => i),
    labels: Array<string>(table.span).fill(''),
  }
  // Packed colour (R + G<<8 + B<<16, as written per vertex) -> structure.
  const structOf = new Map<number, number>()
  table.I.forEach((struct, k) => {
    const [r, g, b] = [table.R[k], table.G[k], table.B[k]]
    cm.R[struct] = r
    cm.G[struct] = g
    cm.B[struct] = b
    // The fourth channel is transparency (FreeSurfer RGBT): alpha = 255 - T.
    cm.A[struct] = 255 - table.T[k]
    cm.labels[struct] = table.labels[k]
    structOf.set(r + (g << 8) + (b << 16), struct)
  })
  const values = new Float32Array(nVertex)
  let unmatched = 0
  for (let i = 0; i < nVertex; i++) {
    const struct = structOf.get(rgb[i] & 0xffffff)
    if (struct === undefined) unmatched++
    else values[i] = struct
  }
  if (unmatched > 0) {
    log.warn(
      `ANNOT: ${unmatched} of ${nVertex} vertex colours match no structure`,
    )
  }
  return { values, nFrame4D: 1, colormapLabel: makeLabelLut(cm) }
}
