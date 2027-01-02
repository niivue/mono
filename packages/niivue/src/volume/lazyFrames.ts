import { SeekStream } from '@/codecs/NVSeekStream'
import { log } from '@/logger'
import { NiiDataType } from '@/NVConstants'
import type { NVImage } from '@/NVTypes'
import { hasTimeFrames, nii2volume } from './NVVolume'
import { isUnoriented, readHeader } from './readers/nii'
import { cloneNiftiHeader, dimsForFrames, swapToNativeEndian } from './utils'

/**
 * The first frame of a 4D NIfTI file, with a `frameSource` that reads the
 * others from it on demand. Null, for the caller to load it whole, if it has no
 * time frames or cannot be read this way.
 */
export async function openLazyFrames(
  src: string | File,
  name: string,
  fetchImpl?: typeof fetch,
  index?: string | File,
): Promise<NVImage | null> {
  let stream: SeekStream | undefined
  try {
    const source = await SeekStream.open(src, fetchImpl, index)
    stream = source
    let at = 0
    const hdr = await readHeader({
      read: (length) => {
        at += length
        return source.read(at - length, length)
      },
    })
    const dims = hdr?.dims.map((n) => Math.max(1, n)) ?? []
    const count = dims[4] * dims[5] * dims[6]
    const start = Number(hdr?.vox_offset)
    const frameBytes =
      (dims[1] * dims[2] * dims[3] * (hdr?.numBitsPerVoxel ?? 0)) / 8
    if (
      !hdr ||
      count < 2 ||
      !hasTimeFrames(hdr) ||
      // Each 64-bit integer frame converts to the type that its values fit.
      hdr.datatypeCode === NiiDataType.DT_INT64 ||
      hdr.datatypeCode === NiiDataType.DT_UINT64 ||
      !Number.isInteger(frameBytes)
    ) {
      log.info(`${name} cannot be loaded frame by frame; loading it whole`)
      source.close()
      return null
    }
    const length = start + count * frameBytes
    // Also where the browser decoded an encoding that Range requests lack.
    if (!source.isGzip && source.size !== undefined && source.size < length)
      throw new Error('the file is cut off, or is encoded')
    source.spacePoints(length)
    const read = async (frame: number, signal?: AbortSignal) => {
      const { buffer } = await source.read(
        start + frame * frameBytes,
        frameBytes,
        signal,
      )
      const frameHdr = cloneNiftiHeader(hdr, {
        dims: dimsForFrames(hdr.dims, 1),
      })
      swapToNativeEndian(frameHdr, buffer) // and sets its byte order
      return nii2volume(frameHdr, buffer, name, 1, undefined, isUnoriented(hdr))
    }
    return {
      ...(await read(0)),
      // A document that links the URL would load every frame.
      _isUnlinkable: true,
      frameSource: {
        count,
        frame: 0,
        group: {},
        load: async (frame, signal) => (await read(frame, signal)).img ?? [],
        cancel: () => source.close(),
      },
    }
  } catch (error) {
    stream?.close()
    log.warn(`${name} cannot be read frame by frame; loading it whole`, error)
    return null
  }
}
