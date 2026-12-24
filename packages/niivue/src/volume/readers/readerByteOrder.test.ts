import { describe, expect, test } from 'bun:test'
import { concatBytes } from '@/codecs/NVGz'
import { NiiDataType } from '@/NVConstants'
import type { NIFTI1, NIFTI2, TypedVoxelArray } from '@/NVTypes'
import {
  createNiftiHeader,
  hdrToArrayBuffer,
  isPlatformLittleEndian,
  toTypedViewOrU8,
} from '@/volume/utils'
import { loadVolume } from '../NVVolume'
import * as afni from './afni'
import * as mha from './mha'
import * as mif from './mif'
import * as nii from './nii'
import * as nrrd from './nrrd'

// Readers return raw voxel bytes, and the typed-array views built from them
// read in host byte order. A file stored in the other order has to come back
// swapped. Fixtures are synthesized: dev-images has no big-endian volume.
// No value's two bytes are equal, so a missed swap changes every voxel.

const enc = new TextEncoder()
const VALUES = Array.from({ length: 24 }, (_, i) => i * 300 - 2000)

const concat = (...parts: Uint8Array[]): ArrayBuffer =>
  concatBytes(parts).buffer as ArrayBuffer

function int16Bytes(littleEndian: boolean): Uint8Array {
  const bytes = new Uint8Array(VALUES.length * 2)
  const dv = new DataView(bytes.buffer)
  VALUES.forEach((v, i) => {
    dv.setInt16(i * 2, v, littleEndian)
  })
  return bytes
}

type ReadResult = { hdr: NIFTI1 | NIFTI2; img: ArrayBuffer | TypedVoxelArray }

function afniHead(byteOrder: string | null): ArrayBuffer {
  const attribute = (type: string, name: string, value: string): string =>
    [
      `type  = ${type}-attribute`,
      `name  = ${name}`,
      `count = ${value.trim().split(/\s+/).length}`,
      ` ${value}`,
      '',
    ].join('\n')
  const text = [
    attribute('integer', 'DATASET_DIMENSIONS', '4 3 2 0 0'),
    attribute('integer', 'BRICK_TYPES', '1'),
    attribute('integer', 'ORIENT_SPECIFIC', '0 3 4'),
    attribute('float', 'ORIGIN', '10 20 30'),
    attribute('float', 'DELTA', '1 2 3'),
    byteOrder
      ? [
          'type  = string-attribute',
          'name  = BYTEORDER_STRING',
          'count = 10',
          `'${byteOrder}~`,
          '',
        ].join('\n')
      : '',
  ].join('\n')
  return enc.encode(text).buffer as ArrayBuffer
}

function nrrdFile(endian: string | null, littleEndian: boolean): ArrayBuffer {
  const text = [
    'NRRD0004',
    'type: short',
    'dimension: 3',
    'sizes: 4 3 2',
    ...(endian ? [`endian: ${endian}`] : []),
    'encoding: raw',
    '',
    '',
  ].join('\n')
  return concat(enc.encode(text), int16Bytes(littleEndian))
}

function niiBigEndian(): ArrayBuffer {
  const hdr = createNiftiHeader(
    [4, 3, 2],
    [1, 2, 3],
    [1, 0, 0, 0, 0, 2, 0, 0, 0, 0, 3, 0, 0, 0, 0, 1],
    NiiDataType.DT_INT16,
  )
  hdr.littleEndian = false
  return concat(
    hdrToArrayBuffer(hdr, false, true),
    new Uint8Array(4),
    int16Bytes(false),
  )
}

const bigEndian: Record<string, () => Promise<ReadResult>> = {
  nii: async () => await nii.read(niiBigEndian()),
  // loadVolume streams these, rather than calling the reader.
  'nii streamed': async () =>
    await loadVolume(new File([niiBigEndian()], 'be.nii')),
  'afni streamed': async () =>
    await loadVolume(
      new File([afniHead('MSB_FIRST')], 'ramp+orig.HEAD'),
      new File([int16Bytes(false).buffer as ArrayBuffer], 'ramp+orig.BRIK'),
    ),
  nrrd: async () => await nrrd.read(nrrdFile('big', false)),
  mha: async () => {
    const text = [
      'ObjectType = Image',
      'NDims = 3',
      'DimSize = 4 3 2',
      'ElementType = MET_SHORT',
      'BinaryDataByteOrderMSB = True',
      'ElementSpacing = 1 2 3',
      'ElementDataFile = LOCAL',
      '',
    ].join('\n')
    return await mha.read(concat(enc.encode(text), int16Bytes(false)))
  },
  mif: async () => {
    const text = [
      'mrtrix image',
      'dim: 4,3,2',
      'vox: 1,2,3',
      'layout: +0,+1,+2',
      'datatype: Int16BE',
      'file: . 128',
      'END',
      '',
    ].join('\n')
    const head = new Uint8Array(128)
    head.set(enc.encode(text))
    return await mif.read(concat(head, int16Bytes(false)))
  },
  afni: async () =>
    await afni.read(
      afniHead('MSB_FIRST'),
      'ramp+orig.HEAD',
      int16Bytes(false).buffer as ArrayBuffer,
    ),
}

function voxels({ hdr, img }: ReadResult): number[] {
  return Array.from(toTypedViewOrU8(img, hdr.datatypeCode))
}

describe('volume reader byte order', () => {
  for (const [name, load] of Object.entries(bigEndian)) {
    test(`${name} swaps big-endian voxels to host order`, async () => {
      const out = await load()
      expect(out.hdr.datatypeCode).toBe(NiiDataType.DT_INT16)
      expect(voxels(out)).toEqual(VALUES)
      // The header describes the returned bytes, which are now in host order.
      expect(out.hdr.littleEndian).toBe(isPlatformLittleEndian())
    })
  }

  // BYTEORDER_STRING and (for 8-bit data) `endian` are optional. A header
  // without one keeps reading in host order, as before.
  const host = isPlatformLittleEndian()
  test('afni without BYTEORDER_STRING reads host order', async () => {
    const out = await afni.read(
      afniHead(null),
      'ramp+orig.HEAD',
      int16Bytes(host).buffer as ArrayBuffer,
    )
    expect(voxels(out)).toEqual(VALUES)
  })
  test('nrrd without endian reads host order', async () => {
    expect(voxels(await nrrd.read(nrrdFile(null, host)))).toEqual(VALUES)
  })
  test('nrrd with endian: little still reads', async () => {
    expect(voxels(await nrrd.read(nrrdFile('little', true)))).toEqual(VALUES)
  })
})
