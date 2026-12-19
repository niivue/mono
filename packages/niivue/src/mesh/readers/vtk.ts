import { maybeDecompress } from '@/codecs/NVGz'
import { log } from '@/logger'
import { LineReader } from '@/NVLoader'
import type { MZ3, NVTractData } from '@/NVTypes'

export const extensions = ['VTK']
export const type = 'mz3'

/** Line iterator over an ASCII file; null at EOF. */
function textLineReader(
  buffer: ArrayBuffer,
): (skipBlank?: boolean) => string | null {
  const lines = new TextDecoder('utf-8').decode(buffer).split(/\r?\n/)
  let lineIdx = 0
  return (skipBlank = true) => {
    while (lineIdx < lines.length) {
      const line = lines[lineIdx++]
      if (skipBlank && line.trim() === '') continue
      return line
    }
    return null
  }
}

/** Encoding line after the signature. Per spec a title precedes it; some tools omit it. */
function readEncoding<T extends string | null>(readLine: () => T): T {
  const line = readLine()
  return line && !line.startsWith('ASCII') && !line.startsWith('BINARY')
    ? readLine()
    : line
}

/** Whitespace-delimited ASCII token reader with optional initial line. */
function createAsciiTokenReader(
  readLine: (skipBlank?: boolean) => string | null,
  eofError: string,
  initialLine?: string,
): { nextFloat: () => number; nextInt: () => number } {
  let buf = initialLine ? initialLine.trim().split(/\s+/).filter(Boolean) : []
  let idx = 0
  const nextToken = (): string => {
    while (idx >= buf.length) {
      const l = readLine(true)
      if (!l) throw new Error(eofError)
      buf = l.trim().split(/\s+/).filter(Boolean)
      idx = 0
    }
    return buf[idx++]
  }
  return {
    nextFloat: () => parseFloat(nextToken()),
    nextInt: () => parseInt(nextToken(), 10),
  }
}

/** Fill `out` from whitespace-separated ASCII values; returns the count read before EOF. */
function readTxtFloats(
  readLine: () => string | null,
  out: Float32Array,
): number {
  let v = 0
  while (v < out.length) {
    const line = readLine()
    if (!line) break
    const vals = line.trim().split(/\s+/)
    for (let i = 0; i < vals.length && v < out.length; i++) {
      out[v++] = parseFloat(vals[i])
    }
  }
  return v
}

function skipMetadata(
  readLine: (skipBlank?: boolean) => string | null,
  firstLine: string | null,
): string | null {
  if (!firstLine?.startsWith('METADATA')) return firstLine
  let line: string | null = firstLine
  do {
    line = readLine(false)
  } while (line?.trim())
  return readLine(true)
}

/** Big-endian binary POINTS after `pointsLine` ("POINTS 10261 float"); advances `lines.pos`. */
function readBinaryPoints(
  lines: LineReader,
  reader: DataView,
  pointsLine: string,
): Float32Array {
  const isFloat64 = pointsLine.includes('double')
  const nvert3 = parseInt(pointsLine.trim().split(/\s+/)[1], 10) * 3
  const positions = new Float32Array(nvert3)
  if (isFloat64) {
    for (let i = 0; i < nvert3; i++) {
      positions[i] = reader.getFloat64(lines.pos, false)
      lines.pos += 8
    }
  } else {
    for (let i = 0; i < nvert3; i++) {
      positions[i] = reader.getFloat32(lines.pos, false)
      lines.pos += 4
    }
  }
  return positions
}

/** Read `count` big-endian int32 or int64 (low 32 bits) values; advances `lines.pos`. */
function readBinaryUint32s(
  lines: LineReader,
  reader: DataView,
  count: number,
  isInt64: boolean,
  out = new Uint32Array(count),
): { values: Uint32Array; overflowed: boolean } {
  let overflowed = false
  if (isInt64) {
    for (let i = 0; i < count; i++) {
      if (reader.getInt32(lines.pos, false) !== 0) overflowed = true
      lines.pos += 4
      out[i] = reader.getInt32(lines.pos, false)
      lines.pos += 4
    }
  } else {
    for (let i = 0; i < count; i++) {
      out[i] = reader.getInt32(lines.pos, false)
      lines.pos += 4
    }
  }
  return { values: out, overflowed }
}

function tractData(vertices: Float32Array, offsets: Uint32Array): NVTractData {
  return {
    vertices,
    offsets,
    dpv: {},
    dps: {},
    groups: {},
    dpvMeta: {},
    dpsMeta: {},
  }
}

function buildClassicLines(
  positions: Float32Array,
  nCount: number,
  nextInt: () => number,
): NVTractData {
  let npt = 0
  const offsetArr: number[] = [0]
  const pts: number[] = []
  for (let c = 0; c < nCount; c++) {
    const numPoints = nextInt()
    npt += numPoints
    offsetArr.push(npt)
    for (let i = 0; i < numPoints; i++) {
      const idx = nextInt() * 3
      pts.push(positions[idx], positions[idx + 1], positions[idx + 2])
    }
  }
  return tractData(Float32Array.from(pts), Uint32Array.from(offsetArr))
}

function readTxtVTK(buffer: ArrayBuffer): MZ3 {
  const readLine = textLineReader(buffer)
  let line = readLine(true)
  if (!line?.startsWith('# vtk DataFile')) throw new Error('Invalid VTK mesh')
  line = readEncoding(readLine)
  if (!line?.startsWith('ASCII'))
    throw new Error('Invalid VTK mesh, expected ASCII')
  line = readLine(true)
  if (!line?.includes('POLYDATA'))
    throw new Error('Only able to read VTK POLYDATA')
  line = readLine(true)
  if (!line?.includes('POINTS'))
    throw new Error('Invalid VTK mesh, expected POINTS')
  const nvert = parseInt(line.trim().split(/\s+/)[1], 10)
  if (!Number.isFinite(nvert) || nvert < 1) throw new Error('Invalid VTK mesh')
  const positions = new Float32Array(nvert * 3)
  if (readTxtFloats(readLine, positions) < positions.length) {
    throw new Error('Invalid VTK mesh')
  }
  line = readLine(true)
  if (!line) throw new Error('Invalid VTK mesh')
  const header = line.trim().split(/\s+/)
  const section = header[0]
  const tris: number[] = []
  const { nextFloat } = createAsciiTokenReader(readLine, 'Invalid VTK mesh')
  if (section.includes('POLYGONS')) {
    const npoly = parseInt(header[1], 10)
    for (let i = 0; i < npoly; i++) {
      const n = nextFloat()
      if (!Number.isFinite(n) || n < 3) continue
      const first = nextFloat()
      let prev = nextFloat()
      for (let t = 0; t < n - 2; t++) {
        const curr = nextFloat()
        tris.push(first, prev, curr)
        prev = curr
      }
    }
  } else if (section.includes('TRIANGLE_STRIPS')) {
    const nstrip = parseInt(header[1], 10)
    for (let i = 0; i < nstrip; i++) {
      const n = nextFloat()
      if (!Number.isFinite(n) || n < 3) continue
      let idx0 = nextFloat()
      let idx1 = nextFloat()
      for (let t = 0; t < n - 2; t++) {
        const idx2 = nextFloat()
        if (t % 2) tris.push(idx2, idx1, idx0)
        else tris.push(idx0, idx1, idx2)
        idx0 = idx1
        idx1 = idx2
      }
    }
  } else if (section.includes('LINES')) {
    throw new Error('VTK LINES not supported for mesh importer')
  } else {
    throw new Error(`Unsupported ASCII VTK datatype ${section}`)
  }
  return { positions, indices: new Uint32Array(tris) }
}

export async function read(buffer: ArrayBuffer): Promise<MZ3> {
  buffer = await maybeDecompress(buffer)
  if (buffer.byteLength < 20) {
    throw new Error(`File too small to be VTK: bytes = ${buffer.byteLength}`)
  }
  const lines = new LineReader(buffer)
  const readStr = () => lines.readLine()
  let line = readStr()
  if (!line.startsWith('# vtk DataFile')) throw new Error('Invalid VTK mesh')
  line = readEncoding(readStr)
  if (line.startsWith('ASCII')) return readTxtVTK(buffer)
  if (!line.startsWith('BINARY')) {
    throw new Error(`Invalid VTK image, expected ASCII or BINARY ${line}`)
  }
  line = readStr()
  if (!line.includes('POLYDATA')) {
    throw new Error(`Only able to read VTK POLYDATA ${line}`)
  }
  line = readStr()
  if (
    !line.includes('POINTS') ||
    (!line.includes('double') && !line.includes('float'))
  ) {
    log.warn(`Only able to read VTK float or double POINTS${line}`)
  }
  const reader = new DataView(buffer)
  const positions = readBinaryPoints(lines, reader, line)
  line = readStr()
  const items = line.trim().split(/\s+/)
  const tris: number[] = []
  if (items[0].includes('LINES')) {
    throw new Error('VTK LINES not supported for mesh importer')
  } else if (items[0].includes('TRIANGLE_STRIPS')) {
    const nstrip = parseInt(items[1], 10)
    for (let i = 0; i < nstrip; i++) {
      const ntri = reader.getInt32(lines.pos, false) - 2
      lines.pos += 4
      for (let t = 0; t < ntri; t++) {
        if (t % 2) {
          tris.push(
            reader.getInt32(lines.pos + 8, false),
            reader.getInt32(lines.pos + 4, false),
            reader.getInt32(lines.pos, false),
          )
        } else {
          tris.push(
            reader.getInt32(lines.pos, false),
            reader.getInt32(lines.pos + 4, false),
            reader.getInt32(lines.pos + 8, false),
          )
        }
        lines.pos += 4
      }
      lines.pos += 8
    }
  } else if (items[0].includes('POLYGONS')) {
    const npoly = parseInt(items[1], 10)
    const byteOffsetAfterPoly = lines.pos
    const maybeOffsetsLine = readStr()
    if (maybeOffsetsLine.startsWith('OFFSETS')) {
      const { values: offset, overflowed } = readBinaryUint32s(
        lines,
        reader,
        npoly,
        maybeOffsetsLine.includes('int64'),
      )
      if (!Number.isSafeInteger(npoly) || npoly >= 2147483648 || overflowed) {
        throw new Error('values exceed 2GB limit')
      }
      const connLine = readStr()
      if (!connLine.startsWith('CONNECTIVITY')) {
        throw new Error('Expected CONNECTIVITY after OFFSETS')
      }
      const { values: connectivity } = readBinaryUint32s(
        lines,
        reader,
        offset[npoly - 1],
        connLine.includes('int64'),
      )
      for (let i = 0; i < npoly; i++) {
        const start = i === 0 ? 0 : offset[i - 1]
        const end = offset[i]
        for (let t = 1; t < end - start - 1; t++) {
          tris.push(
            connectivity[start],
            connectivity[start + t],
            connectivity[start + t + 1],
          )
        }
      }
    } else {
      lines.pos = byteOffsetAfterPoly
      for (let i = 0; i < npoly; i++) {
        const ntri = reader.getInt32(lines.pos, false) - 2
        if (i === 0 && ntri > 65535) {
          throw new Error(
            'Invalid VTK binary polygons using little-endian data (MRtrix)',
          )
        }
        lines.pos += 4
        const fx = reader.getInt32(lines.pos, false)
        lines.pos += 4
        let fy = reader.getInt32(lines.pos, false)
        lines.pos += 4
        for (let t = 0; t < ntri; t++) {
          const fz = reader.getInt32(lines.pos, false)
          lines.pos += 4
          tris.push(fx, fy, fz)
          fy = fz
        }
      }
    }
  } else {
    throw new Error(`Unsupported binary VTK datatype ${items[0]}`)
  }
  return { positions, indices: new Uint32Array(tris) }
}

/**
 * Probe a decompressed VTK buffer to determine if it contains
 * triangulated mesh data (POLYGONS/TRIANGLE_STRIPS) or streamlines (LINES).
 */
export function probeVTKContent(buffer: ArrayBuffer): 'mesh' | 'tract' {
  const len = buffer.byteLength
  if (len < 20) return 'mesh'
  const lines = new LineReader(buffer)
  const nextLine = (skipBlank = true) =>
    lines.pos < len ? lines.readLine(skipBlank) : null
  let line = nextLine()
  if (!line?.startsWith('# vtk DataFile')) return 'mesh'
  line = readEncoding(nextLine)
  const isAscii = !!line?.startsWith('ASCII')
  if (!isAscii && !line?.startsWith('BINARY')) return 'mesh'
  nextLine() // DATASET POLYDATA
  line = nextLine() // POINTS nvert type
  if (!line?.includes('POINTS')) return 'mesh'
  const nvert = parseInt(line.trim().split(/\s+/)[1], 10) || 0
  if (isAscii) {
    // Byte-scan past nvert * 3 whitespace-separated tokens without decoding strings.
    const bytes = new Uint8Array(buffer)
    const target = nvert * 3
    let v = 0
    let pos = lines.pos
    let inTok = false
    while (pos < len && v < target) {
      const b = bytes[pos++]
      const isWs =
        b === 32 || b === 9 || b === 10 || b === 13 || b === 12 || b === 11
      if (isWs) {
        inTok = false
      } else if (!inTok) {
        inTok = true
        v++
      }
    }
    if (target > 0) {
      // Finish the current token and advance past the end of its line.
      while (pos < len && bytes[pos] !== 10 && bytes[pos] !== 13) pos++
      while (pos < len && (bytes[pos] === 10 || bytes[pos] === 13)) pos++
      lines.pos = pos
    }
    line = skipMetadata(nextLine, nextLine(true))
  } else {
    const bytesPerVal = line.includes('double') ? 8 : 4
    lines.pos += nvert * 3 * bytesPerVal
    line = nextLine()
  }
  return line?.includes('LINES') ? 'tract' : 'mesh'
}

/** Parse ASCII VTK LINES into NVTractData. */
function readTxtVTKLines(buffer: ArrayBuffer): NVTractData {
  const readLine = textLineReader(buffer)
  readLine(true) // # vtk DataFile
  readEncoding(readLine)
  readLine(true) // DATASET POLYDATA
  const pointsLine = readLine(true)
  if (!pointsLine?.includes('POINTS')) {
    throw new Error('Invalid VTK LINES: expected POINTS')
  }
  const nvert = parseInt(pointsLine.trim().split(/\s+/)[1], 10)
  const positions = new Float32Array(nvert * 3)
  readTxtFloats(readLine, positions)
  const line = skipMetadata(readLine, readLine(true))
  if (!line?.includes('LINES')) {
    throw new Error('Invalid VTK: expected LINES section')
  }
  const nCount = parseInt(line.trim().split(/\s+/)[1], 10)
  if (nCount < 1) throw new Error('Corrupted VTK ASCII LINES')
  const dataLine = readLine(true)
  if (!dataLine) throw new Error('Invalid VTK LINES data')

  if (dataLine.startsWith('OFFSETS')) {
    const offsets = new Uint32Array(nCount + 1)
    let c = 0
    while (c < nCount) {
      const l = readLine(true)
      if (!l) break
      const vals = l.trim().split(/\s+/)
      for (let i = 0; i < vals.length && c < nCount; i++) {
        offsets[c++] = parseInt(vals[i], 10)
      }
    }
    offsets[nCount] = nvert
    return tractData(positions, offsets)
  }

  const { nextInt } = createAsciiTokenReader(
    readLine,
    'Invalid VTK LINES data',
    dataLine,
  )
  return buildClassicLines(positions, nCount, nextInt)
}

/** Parse VTK LINES (both ASCII and binary) into NVTractData. */
export function readVTKLines(buffer: ArrayBuffer): NVTractData {
  const lines = new LineReader(buffer)
  const readStr = () => lines.readLine()
  readStr() // signature
  if (readEncoding(readStr).startsWith('ASCII')) {
    return readTxtVTKLines(buffer)
  }
  readStr() // DATASET POLYDATA
  let line = readStr() // POINTS nvert type
  const reader = new DataView(buffer)
  const positions = readBinaryPoints(lines, reader, line)
  const nvert = positions.length / 3
  line = readStr() // LINES n_count ...
  const nCount = parseInt(line.trim().split(/\s+/)[1], 10)

  const posOK = lines.pos
  line = readStr()
  if (line.startsWith('OFFSETS')) {
    const offsets = new Uint32Array(nCount + 1)
    const { overflowed } = readBinaryUint32s(
      lines,
      reader,
      nCount,
      line.includes('int64'),
      offsets,
    )
    if (overflowed) {
      log.warn('int32 overflow: JavaScript does not support int64')
    }
    offsets[nCount] = nvert
    return tractData(positions, offsets)
  }

  lines.pos = posOK
  return buildClassicLines(positions, nCount, () => {
    const v = reader.getInt32(lines.pos, false)
    lines.pos += 4
    return v
  })
}
