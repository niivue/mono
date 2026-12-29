// Imported by the load worker, whose bundle is inlined: keep NVCmaps and its
// tables out of here.
import { log } from '@/logger'

// ponytail: caps a label table at what one LUT texture holds on the default
// WebGPU limit (256 wide x 8192 rows). In the generated palette, IDs past it
// take idColor in the shaders and offTableAlpha, so none can be hidden or
// selected on its own.
export const MAX_LABEL_IDS = 256 * 8192

/** A FreeSurfer colour table: entry k names structure `I[k]`, `T` its transparency. */
export type ColorTable = {
  /** One past the largest ID the table may hold. */
  span: number
  I: number[]
  R: number[]
  G: number[]
  B: number[]
  T: number[]
  /** Explicit alpha for CIFTI labels. */
  A?: number[]
  labels: string[]
}

/** Tag before a colour table in annotation and MGH files. */
export const TAG_COLOR_TABLE = 1

/**
 * Read the big-endian colour table at `pos`, just past its tag. Null for the
 * old layout (positive version) or an absurd span; throws RangeError when cut
 * short.
 */
export function readColorTable(view: DataView, pos: number): ColorTable | null {
  const version = view.getInt32(pos, false)
  const span = view.getInt32(pos + 4, false)
  const fileNameLen = view.getInt32(pos + 8, false)
  if (version > 0 || span < 0 || span > MAX_LABEL_IDS || fileNameLen < 0)
    return null
  pos += 12 + fileNameLen
  const nEntries = view.getInt32(pos, false)
  pos += 4
  const table: ColorTable = {
    span,
    I: [],
    R: [],
    G: [],
    B: [],
    T: [],
    labels: [],
  }
  const text = new TextDecoder()
  for (let e = 0; e < nEntries; e++) {
    const id = view.getInt32(pos, false)
    const len = view.getInt32(pos + 4, false)
    const label = text
      .decode(new Uint8Array(view.buffer, view.byteOffset + pos + 8, len))
      .replace(/\0.*$/s, '')
    pos += 8 + len
    const [r, g, b, t] = [0, 4, 8, 12].map((o) => view.getInt32(pos + o, false))
    pos += 16
    if (id < 0 || id >= span) {
      log.warn('colour table entry out of range')
      continue
    }
    table.I.push(id)
    table.R.push(r)
    table.G.push(g)
    table.B.push(b)
    table.T.push(t)
    table.labels.push(label)
  }
  return table
}
