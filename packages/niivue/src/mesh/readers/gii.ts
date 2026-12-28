import { decompress } from '@/codecs/NVGz'
import { base64ToBytes } from '@/documentJson'
import { log } from '@/logger'
import type { ColorMap, MZ3 } from '@/NVTypes'
import { decodeXmlEntities } from '@/volume/tiffMetadata'
import { makeLabelLut } from '../../cmap/NVCmaps.js'

type XmlTag = {
  name: string
  startPos: number
  contentStartPos: number
  contentEndPos: number
  endPos: number
}

export const extensions = ['GII']
export const type = 'mz3'

function viewToArrayBuffer(view: ArrayBufferView): ArrayBuffer {
  return view.buffer.slice(
    view.byteOffset,
    view.byteOffset + view.byteLength,
  ) as ArrayBuffer
}

function transposeTriples(arr: Float32Array | Uint32Array): void {
  const tmp = arr.slice()
  const np = tmp.length / 3
  let j = 0
  for (let p = 0; p < np; p++) {
    for (let i = 0; i < 3; i++) {
      arr[j++] = tmp[i * np + p]
    }
  }
}

export async function read(buffer: ArrayBuffer, n_vert = 0): Promise<MZ3> {
  let len = buffer.byteLength
  if (len < 20) {
    throw new Error(`File too small to be GII: bytes = ${len}`)
  }
  let chars = new TextDecoder('ascii').decode(buffer)
  if (chars[0].charCodeAt(0) === 31) {
    // raw GIFTI saved as .gii.gz is smaller than gz GIFTI due to base64 overhead
    const raw = await decompress(new Uint8Array(buffer))
    buffer = viewToArrayBuffer(raw)
    chars = new TextDecoder('ascii').decode(buffer)
  }
  const utf8 = new TextDecoder()
  const decodeSlice = (start: number, end: number): string => {
    const s = Math.max(0, Math.min(start, buffer.byteLength))
    const e = Math.max(s, Math.min(end, buffer.byteLength))
    return e > s ? utf8.decode(new Uint8Array(buffer, s, e - s)).trim() : ''
  }
  let pos = 0
  function readXMLtag(): XmlTag {
    let isEmptyTag = true
    let startPos = pos
    while (isEmptyTag) {
      while (pos < len && chars[pos] !== '<') {
        pos++
      }
      startPos = pos
      while (pos < len && chars[pos] !== '>') {
        pos++
      }
      isEmptyTag = chars[pos - 1] === '/'
      if (startPos + 1 < len && chars[startPos + 1] === '/') {
        pos += 1
        isEmptyTag = true
      }
      if (pos >= len) {
        break
      }
    }
    const tagString = decodeSlice(startPos + 1, pos)
    const startTag = tagString.split(' ')[0].trim()
    const contentStartPos = pos
    let contentEndPos = pos
    let endPos = pos
    if (chars[startPos + 1] !== '?' && chars[startPos + 1] !== '!') {
      const endTag = `</${startTag}>`
      contentEndPos = chars.indexOf(endTag, contentStartPos)
      endPos = contentEndPos + endTag.length - 1
    }
    return {
      name: tagString,
      startPos,
      contentStartPos,
      contentEndPos,
      endPos,
    }
  }
  let tag = readXMLtag()
  if (!tag.name.startsWith('?xml')) {
    throw new Error('readGII: Invalid XML file')
  }
  while (!tag.name.startsWith('GIFTI') && tag.endPos < len) {
    tag = readXMLtag()
  }
  if (
    !tag.name.startsWith('GIFTI') ||
    tag.contentStartPos === tag.contentEndPos
  ) {
    throw new Error('readGII: XML file does not include GIFTI tag')
  }
  len = tag.contentEndPos
  let positions = new Float32Array()
  let indices = new Uint32Array()
  const scalarChunks: Float32Array[] = []
  let totalScalarLen = 0
  let anatomicalStructurePrimary = ''
  let isIdx = false
  let isPts = false
  let isVectors = false
  let isColMajor = false
  let Dims = [1, 1, 1]
  const FreeSurferTranlate = [0, 0, 0]
  let dataType = 0
  let isGzip = false
  let isASCII = false
  let nvert = 0
  let isDataSpaceScanner = false
  tag.endPos = tag.contentStartPos
  let line = ''
  function readNumericTag(tagName: string, isFloat = false): number {
    const p = line.indexOf(tagName)
    if (p < 0) {
      return 1
    }
    const spos = line.indexOf('"', p) + 1
    const epos = line.indexOf('"', spos)
    const str = line.slice(spos, epos)
    if (isFloat) {
      return parseFloat(str)
    }
    return parseInt(str, 10)
  }
  function readBracketTag(tagName: string): string {
    const p = line.indexOf(tagName)
    if (p < 0) {
      return ''
    }
    const spos = p + tagName.length
    const epos = line.indexOf(']', spos)
    return line.slice(spos, epos)
  }
  const Labels: ColorMap = { R: [], G: [], B: [], A: [], I: [], labels: [] }
  while (tag.endPos < len && tag.name.length > 1) {
    tag = readXMLtag()
    if (/^Label\s/.test(tag.name)) {
      line = tag.name
      Labels.I.push(readNumericTag('Key='))
      Labels.R.push(Math.round(255 * readNumericTag('Red=', true)))
      Labels.G.push(Math.round(255 * readNumericTag('Green=', true)))
      Labels.B.push(Math.round(255 * readNumericTag('Blue=', true)))
      Labels.A.push(Math.round(255 * readNumericTag('Alpha', true)))
      line = decodeSlice(tag.contentStartPos + 1, tag.contentEndPos)
      Labels.labels?.push(
        line.startsWith('<![CDATA[')
          ? readBracketTag('<![CDATA[')
          : decodeXmlEntities(line),
      )
    }
    if (tag.name.trim() === 'Data') {
      if (isVectors) {
        continue
      }
      line = decodeSlice(tag.contentStartPos + 1, tag.contentEndPos)
      let datBin: Int32Array | Float32Array | Uint8Array
      if (isASCII) {
        const nvert = Dims[0] * Dims[1] * Dims[2]
        const lines = line.split(/\s+/)
        if (nvert !== lines.length) {
          throw new Error('Unable to parse ASCII GIfTI')
        }
        if (dataType === 2) {
          dataType = 8
        }
        if (dataType === 32) {
          dataType = 16
        }
        if (dataType === 8) {
          datBin = new Int32Array(nvert)
          for (let v = 0; v < nvert; v++) {
            datBin[v] = parseInt(lines[v], 10)
          }
        } else {
          datBin = new Float32Array(nvert)
          for (let v = 0; v < nvert; v++) {
            datBin[v] = parseFloat(lines[v])
          }
        }
      } else {
        if (isGzip) {
          datBin = await decompress(base64ToBytes(line))
        } else {
          datBin = base64ToBytes(line)
        }
      }
      if (isPts) {
        if (dataType !== 16) {
          log.warn('expect positions as FLOAT32')
        }
        positions = new Float32Array(
          viewToArrayBuffer(datBin as ArrayBufferView),
        )
        if (isColMajor) transposeTriples(positions)
      } else if (isIdx) {
        if (dataType !== 8) {
          log.warn('expect indices as INT32')
        }
        indices = new Uint32Array(viewToArrayBuffer(datBin as ArrayBufferView))
        if (isColMajor) transposeTriples(indices)
      } else {
        nvert = Dims[0] * Dims[1] * Dims[2]
        if (n_vert !== 0) {
          if (nvert % n_vert !== 0) {
            log.warn(
              `Number of vertices in scalar overlay (${nvert}) does not match mesh (${n_vert})`,
            )
          }
        }
        let scalarsNew: Float32Array
        if (dataType === 2) {
          const scalarsInt = new Uint8Array(
            datBin.buffer,
            datBin.byteOffset,
            datBin.byteLength,
          )
          scalarsNew = Float32Array.from(scalarsInt)
        } else if (dataType === 8) {
          const scalarsInt =
            datBin.byteOffset % 4 === 0 && datBin.byteLength % 4 === 0
              ? new Int32Array(
                  datBin.buffer,
                  datBin.byteOffset,
                  datBin.byteLength / 4,
                )
              : new Int32Array(viewToArrayBuffer(datBin))
          scalarsNew = Float32Array.from(scalarsInt)
        } else if (dataType === 16) {
          scalarsNew =
            datBin.byteOffset % 4 === 0 && datBin.byteLength % 4 === 0
              ? new Float32Array(
                  datBin.buffer,
                  datBin.byteOffset,
                  datBin.byteLength / 4,
                )
              : new Float32Array(viewToArrayBuffer(datBin))
        } else if (dataType === 32) {
          const scalarFloat =
            datBin.byteOffset % 8 === 0 && datBin.byteLength % 8 === 0
              ? new Float64Array(
                  datBin.buffer,
                  datBin.byteOffset,
                  datBin.byteLength / 8,
                )
              : new Float64Array(viewToArrayBuffer(datBin))
          scalarsNew = Float32Array.from(scalarFloat)
        } else {
          throw new Error(`Invalid dataType: ${dataType}`)
        }
        scalarChunks.push(scalarsNew)
        totalScalarLen += scalarsNew.length
      }
      continue
    }
    if (tag.name.trim() === 'DataSpace') {
      line = decodeSlice(tag.contentStartPos + 1, tag.contentEndPos)
      if (line.includes('NIFTI_XFORM_SCANNER_ANAT')) {
        isDataSpaceScanner = true
      }
    }
    if (tag.name.trim() === 'MD') {
      line = decodeSlice(tag.contentStartPos + 1, tag.contentEndPos)
      if (
        line.includes('AnatomicalStructurePrimary') &&
        line.includes('CDATA[')
      ) {
        anatomicalStructurePrimary =
          readBracketTag('<Value><![CDATA[').toUpperCase()
      }
      if (line.includes('VolGeom') && line.includes('CDATA[')) {
        let e = -1
        if (line.includes('VolGeomC_R')) {
          e = 0
        }
        if (line.includes('VolGeomC_A')) {
          e = 1
        }
        if (line.includes('VolGeomC_S')) {
          e = 2
        }
        if (e < 0) {
          continue
        }
        FreeSurferTranlate[e] = parseFloat(readBracketTag('<Value><![CDATA['))
      }
    }
    if (!tag.name.startsWith('DataArray')) {
      continue
    }
    line = tag.name
    Dims = [1, 1, 1]
    isGzip = line.includes('Encoding="GZipBase64Binary"')
    isASCII = line.includes('Encoding="ASCII"')
    isIdx = line.includes('Intent="NIFTI_INTENT_TRIANGLE"')
    isPts = line.includes('Intent="NIFTI_INTENT_POINTSET"')
    isVectors = line.includes('Intent="NIFTI_INTENT_VECTOR"')
    isColMajor = line.includes('ArrayIndexingOrder="ColumnMajorOrder"')
    if (line.includes('DataType="NIFTI_TYPE_UINT8"')) {
      dataType = 2
    }
    if (line.includes('DataType="NIFTI_TYPE_INT32"')) {
      dataType = 8
    }
    if (line.includes('DataType="NIFTI_TYPE_FLOAT32"')) {
      dataType = 16
    }
    if (line.includes('DataType="NIFTI_TYPE_FLOAT64"')) {
      dataType = 32
    }
    Dims[0] = readNumericTag('Dim0=')
    Dims[1] = readNumericTag('Dim1=')
    Dims[2] = readNumericTag('Dim2=')
  }
  let scalars: Float32Array
  if (scalarChunks.length === 0) {
    scalars = new Float32Array()
  } else if (scalarChunks.length === 1) {
    scalars = scalarChunks[0]
  } else {
    scalars = new Float32Array(totalScalarLen)
    let offset = 0
    for (let i = 0; i < scalarChunks.length; i++) {
      scalars.set(scalarChunks[i], offset)
      offset += scalarChunks[i].length
    }
  }
  let colormapLabel: unknown
  if (Labels.I.length > 1) {
    const hasAlpha = Labels.A.some((a) => a > 0)
    if (!hasAlpha) {
      Labels.A.fill(255)
    }
    colormapLabel = makeLabelLut(Labels)
  }
  if (n_vert > 0) {
    const out: MZ3 & { anatomicalStructurePrimary?: string } = {
      scalars,
      colormapLabel,
    }
    out.anatomicalStructurePrimary = anatomicalStructurePrimary
    return out as MZ3
  }
  if (
    positions.length > 2 &&
    !isDataSpaceScanner &&
    (FreeSurferTranlate[0] !== 0 ||
      FreeSurferTranlate[1] !== 0 ||
      FreeSurferTranlate[2] !== 0)
  ) {
    nvert = Math.floor(positions.length / 3)
    let i = 0
    for (let v = 0; v < nvert; v++) {
      positions[i] += FreeSurferTranlate[0]
      i++
      positions[i] += FreeSurferTranlate[1]
      i++
      positions[i] += FreeSurferTranlate[2]
      i++
    }
  }
  const out: MZ3 & { anatomicalStructurePrimary?: string } = {
    positions,
    indices,
    scalars,
    colormapLabel,
  }
  out.anatomicalStructurePrimary = anatomicalStructurePrimary
  return out as MZ3
}
