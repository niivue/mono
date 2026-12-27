import { log } from '@/logger'
import {
  isVolumeExtension,
  readVolumeScalars,
  sampleVolumeScalars,
} from '@/mesh/layers'
import * as NVLoader from '@/NVLoader'
import type { MeshLayerFromUrlOptions, NVTractData } from '@/NVTypes'
import { readMRtrixHeader } from './readers/tck'

/** Extensions that provide per-vertex scalar data for tracts. */
const dpvExtensions = new Set(['TSF'])

/** Extensions that provide per-streamline scalar data for tracts. */
const dpsExtensions = new Set(['TXT'])

/**
 * Read MRtrix TSF (Track Scalar File) format — per-vertex scalars.
 * https://mrtrix.readthedocs.io/en/dev/getting_started/image_data.html#track-scalar-file-format-tsf
 *
 * Same binary layout as TCK but with one float per vertex instead of xyz triples.
 * NaN marks streamline boundaries, Infinity marks EOF.
 */
function readTSF(buffer: ArrayBuffer, nVertices: number): Float32Array {
  const len = buffer.byteLength
  if (len < 20) throw new Error('File too small to be TSF')
  const lines = new NVLoader.LineReader(buffer)

  const sig = lines.readLine()
  if (!sig.includes('mrtrix track scalars')) {
    throw new Error('Not a valid TSF file')
  }

  const { header, dataOffset } = readMRtrixHeader(lines)
  if (
    header.some(
      (line) =>
        line.toLowerCase().startsWith('datatype:') &&
        !line.endsWith('Float32LE'),
    )
  ) {
    throw new Error('Only supports TSF files with Float32LE')
  }
  if (dataOffset < 20)
    throw new Error('Not a valid TSF file (missing file offset)')

  let pos = dataOffset
  const reader = new DataView(buffer)
  const vals = new Float32Array(nVertices)
  let npt = 0

  while (pos + 4 <= len && npt < nVertices) {
    const v = reader.getFloat32(pos, true)
    pos += 4
    if (!Number.isFinite(v)) {
      if (!Number.isNaN(v)) break // Infinity = EOF
    } else {
      vals[npt++] = v
    }
  }

  return vals
}

/**
 * Read per-streamline scalars from a plain text file (one value per line).
 * Used by MRtrix workflows for data-per-streamline.
 */
function readTXT(buffer: ArrayBuffer, nStreamlines: number): Float32Array {
  const text = new TextDecoder('utf-8').decode(buffer)
  const lines = text.split(/\r?\n|\r/).filter((l) => l.trim().length > 0)
  const n = nStreamlines > 0 ? nStreamlines : lines.length
  const vals = new Float32Array(n)
  for (let i = 0; i < n && i < lines.length; i++) {
    const v = parseFloat(lines[i].trim())
    vals[i] = Number.isFinite(v) ? v : 0.0
  }
  return vals
}

/**
 * Load tract scalar layers and inject into tract data. TSF files add
 * per-vertex scalars (dpv); TXT files add per-streamline scalars (dps); a
 * voxel volume (NIfTI, MGH, ...) is sampled at every vertex (dpv, frame 0).
 */
export async function loadTractScalars(
  tractData: NVTractData,
  layers: MeshLayerFromUrlOptions[],
): Promise<void> {
  const nVertices = tractData.vertices.length / 3
  const nStreamlines = tractData.offsets.length - 1

  for (const layer of layers) {
    if (Array.isArray(layer.url)) {
      log.warn('A list of labels is a surface layer; a tract cannot take it')
      continue
    }
    const { ext, source } = NVLoader.resolveFormat(
      layer.url,
      layer.name,
      (e) =>
        dpvExtensions.has(e) || dpsExtensions.has(e) || isVolumeExtension(e),
    )
    const buffer = await NVLoader.fetchFile(layer.url)
    const fullName = NVLoader.getName(layer.url)
    // A URL's query (a signed URL, say) is not part of the name; getFileExt
    // skips .gz (lesion.nii.gz -> NII), so drop it first.
    const path =
      typeof layer.url === 'string' ? fullName.split(/[?#]/)[0] : fullName
    const fileName = (path.split('/').pop() ?? path).replace(/\.gz$/i, '')
    // Strip the extension to get the scalar name
    const dotExt = `.${ext.toLowerCase()}`
    const name =
      layer.name ??
      (fileName.toLowerCase().endsWith(dotExt)
        ? fileName.slice(0, -dotExt.length)
        : fileName)

    if (dpvExtensions.has(ext)) {
      tractData.dpv[name] = readTSF(buffer, nVertices)
      log.debug(`Loaded tract dpv "${name}" from TSF: ${nVertices} values`)
    } else if (dpsExtensions.has(ext)) {
      tractData.dps[name] = readTXT(buffer, nStreamlines)
      log.debug(`Loaded tract dps "${name}" from TXT: ${nStreamlines} values`)
    } else {
      const label =
        typeof source === 'string' ? NVLoader.bareUrl(source) : source.name
      const vol = await readVolumeScalars(buffer, ext, label)
      const sampled =
        vol && sampleVolumeScalars(vol, tractData.vertices, 1, label)
      if (!sampled) {
        log.warn(`Tract layers take TSF, TXT or a 3D volume: ${label}`)
        continue
      }
      tractData.dpv[name] = sampled
      log.debug(`Sampled tract dpv "${name}" from ${ext}: ${nVertices} values`)
    }
  }
}
