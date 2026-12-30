import { describe, expect, test } from 'bun:test'
import { concatBytes } from '@/codecs/NVGz'
import type { NIFTI1, NIFTI2, TypedVoxelArray } from '@/NVTypes'
import * as ecat from './ecat'
import * as fib from './fib'
import * as mha from './mha'
import * as mif from './mif'
import * as npy from './npy'
import * as nrrd from './nrrd'
import * as src from './src'
import * as vmr from './vmr'

// Characterization of the headers built by readers that share header setup
// (issue #313). Fixtures are synthesized: dev-images has none of these formats.
// Dims are 4x3x2 so a swapped axis shows up in dims, pixDims or the affine.

const enc = new TextEncoder()

const concat = (...parts: Uint8Array[]): ArrayBuffer =>
  concatBytes(parts).buffer as ArrayBuffer

const bytesOf = (a: ArrayBufferView): Uint8Array =>
  new Uint8Array(a.buffer, a.byteOffset, a.byteLength)

// MAT v4 tag: mtype (tens digit = type), rows, cols, imagf, namlen, name, data.
function matTag(
  name: string,
  mtype: number,
  data: ArrayBufferView,
): Uint8Array {
  const nameBytes = enc.encode(`${name}\0`)
  const head = new Uint32Array([
    mtype,
    data.byteLength / bytesPer(mtype),
    1,
    0,
    nameBytes.length,
  ])
  return new Uint8Array(concat(bytesOf(head), nameBytes, bytesOf(data)))
}

function bytesPer(mtype: number): number {
  return [8, 4, 4, 2, 2, 1][Math.floor(mtype / 10) % 10]
}

function ramp(n: number): number[] {
  return Array.from({ length: n }, (_, i) => i)
}

function summary(out: {
  hdr: NIFTI1 | NIFTI2
  img: ArrayBuffer | TypedVoxelArray
}): Record<string, unknown> {
  const { hdr, img } = out
  return {
    dims: hdr.dims,
    pixDims: hdr.pixDims,
    affine: hdr.affine,
    datatypeCode: hdr.datatypeCode,
    numBitsPerVoxel: hdr.numBitsPerVoxel,
    littleEndian: hdr.littleEndian,
    sform_code: hdr.sform_code,
    description: hdr.description,
    vox_offset: hdr.vox_offset,
    imgBytes: img.byteLength,
  }
}

type ReadResult = { hdr: NIFTI1 | NIFTI2; img: ArrayBuffer | TypedVoxelArray }

/** A (2, 3, 4) array. */
function npyFile(
  descr: string,
  data: ArrayBufferView,
  fortran = 'False',
): ArrayBuffer {
  const text = `{'descr': '${descr}', 'fortran_order': ${fortran}, 'shape': (2, 3, 4), }`
  const head = enc.encode(`${text.padEnd(118, ' ')}\n`)
  const pre = new Uint8Array([0x93, 0x4e, 0x55, 0x4d, 0x50, 0x59, 1, 0, 0, 0])
  new DataView(pre.buffer).setUint16(8, head.length, true)
  return concat(pre, head, bytesOf(data))
}

function ecatFile(
  calibration = 0,
  type = 6,
  voxel: (i: number) => number = (i) => i,
): ArrayBuffer {
  const buf = new ArrayBuffer(1536 + 96)
  const dv = new DataView(buf)
  dv.setInt32(0, 1296127058)
  dv.setInt16(50, 7)
  dv.setFloat32(144, calibration)
  dv.setInt32(512, 30) // one of 31 entries used
  dv.setInt32(524, 1)
  dv.setInt32(532, 3) // first volume at block 3, subheader in block 2
  dv.setUint16(1024, type)
  ;[4, 3, 2].forEach((v, i) => {
    dv.setUint16(1024 + 4 + i * 2, v)
  })
  dv.setFloat32(1024 + 26, 2)
  ;[0.125, 0.25, 0.5].forEach((v, i) => {
    dv.setFloat32(1024 + 34 + i * 4, v)
  })
  dv.setUint32(1024 + 46, 5000)
  for (let i = 0; i < 24; i++) {
    if (type === 7) dv.setInt32(1536 + i * 4, voxel(i))
    else dv.setInt16(1536 + i * 2, voxel(i))
  }
  return buf
}

const fixtures: Record<string, () => Promise<ReadResult>> = {
  fib: async () => {
    const buf = concat(
      matTag('dimension', 20, new Int32Array([4, 3, 2])),
      matTag('voxel_size', 10, new Float32Array([1, 2, 3])),
      matTag('dti_fa', 10, new Float32Array(ramp(24))),
      matTag('report', 50, enc.encode('fib report')),
    )
    return await fib.read(buf)
  },
  src: async () => {
    const buf = concat(
      matTag('dimension', 20, new Int32Array([4, 3, 2])),
      matTag('voxel_size', 10, new Float32Array([1, 2, 3])),
      matTag('image0', 40, new Uint16Array(ramp(24))),
      matTag('image1', 40, new Uint16Array(ramp(24))),
      matTag('report', 50, enc.encode('src report')),
    )
    return await src.read(buf)
  },
  v16: async () => {
    const buf = concat(bytesOf(new Uint16Array([4, 3, 2, ...ramp(24)])))
    return vmr.read(buf, 'a.v16')
  },
  vmr: async () => {
    const n = 24
    const buf = new ArrayBuffer(8 + n + 92 + 14)
    const dv = new DataView(buf)
    ;[4, 4, 3, 2].forEach((v, i) => {
      dv.setUint16(i * 2, v, true)
    })
    dv.setUint32(8 + n + 88, 0, true)
    ;[1.5, 2, 3].forEach((v, i) => {
      dv.setFloat32(8 + n + 92 + 2 + i * 4, v, true)
    })
    return vmr.read(buf, 'a.vmr')
  },
  ecat: async () => ecat.read(ecatFile()),
  npy: async () => npy.read(npyFile('<i2', new Int16Array(ramp(24)))),
  mif: async () => {
    const text = [
      'mrtrix image',
      'dim: 4,3,2',
      'vox: 1,2,3',
      'layout: +0,+1,+2',
      'datatype: Int16LE',
      'transform: 1,0,0,-10',
      'transform: 0,1,0,-20',
      'transform: 0,0,1,-30',
      'comments: mif comment',
      'file: . 256',
      'END',
      '',
    ].join('\n')
    const head = new Uint8Array(256)
    head.set(enc.encode(text))
    return await mif.read(concat(head, bytesOf(new Int16Array(ramp(24)))))
  },
  nrrd: () => readNrrd('\n'),
  mha: () => readMha(true),
}

async function readNrrd(eol: string): Promise<ReadResult> {
  const text = [
    'NRRD0004',
    'type: short',
    'dimension: 3',
    'sizes: 4 3 2',
    'space: left-posterior-superior',
    'space directions: (1,0,0) (0,2,0) (0,0,3)',
    'space origin: (10,20,30)',
    'endian: little',
    'encoding: raw',
    '',
    '',
  ].join(eol)
  return await nrrd.read(
    concat(enc.encode(text), bytesOf(new Int16Array(ramp(24)))),
  )
}

// TransformMatrix is optional in MetaImage; omitted means axis-aligned.
async function readMha(withMatrix: boolean): Promise<ReadResult> {
  return await readMhaSpatial([
    ...(withMatrix ? ['TransformMatrix = 1 0 0 0 1 0 0 0 1'] : []),
    'Offset = 10 20 30',
  ])
}

async function readMhaSpatial(
  spatial: string[],
  dims = ['NDims = 3', 'DimSize = 4 3 2', 'ElementSpacing = 1 2 3'],
): Promise<ReadResult> {
  const text = [
    'ObjectType = Image',
    ...dims,
    'ElementType = MET_SHORT',
    ...spatial,
    'ElementDataFile = LOCAL',
    '',
  ].join('\n')
  return await mha.read(
    concat(enc.encode(text), bytesOf(new Int16Array(ramp(24)))),
  )
}

const expected: Record<string, Record<string, unknown>> = {
  fib: {
    dims: [3, 4, 3, 2, 1, 0, 0, 0],
    pixDims: [1, 1, 2, 3, 1, 0, 0, 0],
    affine: [
      [1, 0, 0, -1.5],
      [0, -2, 0, 2],
      [0, 0, 3, -1.5],
      [0, 0, 0, 1],
    ],
    datatypeCode: 16,
    numBitsPerVoxel: 32,
    littleEndian: true,
    sform_code: 1,
    description: 'fib report',
    vox_offset: 0,
    imgBytes: 96,
  },
  src: {
    dims: [4, 4, 3, 2, 2, 0, 0, 0],
    pixDims: [1, 1, 2, 3, 1, 0, 0, 0],
    affine: [
      [1, 0, 0, -1.5],
      [0, -2, 0, 2],
      [0, 0, 3, -1.5],
      [0, 0, 0, 1],
    ],
    datatypeCode: 512,
    numBitsPerVoxel: 16,
    littleEndian: true,
    sform_code: 1,
    description: 'src report',
    vox_offset: 0,
    imgBytes: 96,
  },
  v16: {
    dims: [3, 4, 3, 2, 0, 0, 0, 0],
    pixDims: [1, 1, 1, 1, 1, 0, 0, 0],
    affine: [
      [0, 0, -1, 0],
      [-1, 0, 0, 1],
      [0, -1, 0, 0.5],
      [0, 0, 0, 1],
    ],
    datatypeCode: 512,
    numBitsPerVoxel: 16,
    littleEndian: true,
    sform_code: 0,
    description: '',
    vox_offset: 0,
    imgBytes: 48,
  },
  vmr: {
    dims: [3, 4, 3, 2, 0, 0, 0, 0],
    pixDims: [1, 1.5, 2, 3, 1, 0, 0, 0],
    affine: [
      [0, 0, -3, 0],
      [-1.5, 0, 0, 1.5],
      [0, -2, 0, 1],
      [0, 0, 0, 1],
    ],
    datatypeCode: 2,
    numBitsPerVoxel: 8,
    littleEndian: false,
    sform_code: 0,
    description: '',
    vox_offset: 0,
    imgBytes: 24,
  },
  ecat: {
    dims: [3, 4, 3, 2, 1, 0, 0, 0],
    pixDims: [1, 1.25, 2.5, 5, 5, 0, 0, 0],
    affine: [
      [-1.25, 0, 0, 1.25],
      [0, -2.5, 0, 1.25],
      [0, 0, -5, 0],
      [0, 0, 0, 1],
    ],
    datatypeCode: 16,
    numBitsPerVoxel: 32,
    littleEndian: false,
    sform_code: 1,
    description: '',
    vox_offset: 0,
    imgBytes: 96,
  },
  npy: {
    dims: [3, 4, 3, 2, 1, 1, 1, 1],
    pixDims: [1, 1, 1, 1, 1, 0, 0, 0],
    affine: [
      [1, 0, 0, -1],
      [0, -1, 0, 0.5],
      [0, 0, -1, 0],
      [0, 0, 0, 1],
    ],
    datatypeCode: 4,
    numBitsPerVoxel: 16,
    littleEndian: true,
    sform_code: 0,
    description: '',
    vox_offset: 0,
    imgBytes: 48,
  },
  mif: {
    dims: [3, 4, 3, 2, 1, 1, 1, 1],
    pixDims: [1, 1, 2, 3, 1, 0, 0, 0],
    affine: [
      [1, 0, 0, -10],
      [0, 2, 0, -20],
      [0, 0, 3, -30],
      [0, 0, 0, 1],
    ],
    datatypeCode: 4,
    numBitsPerVoxel: 16,
    littleEndian: true,
    sform_code: 0,
    description: 'mif comment',
    vox_offset: 256,
    imgBytes: 48,
  },
  nrrd: {
    dims: [3, 4, 3, 2, 0, 0, 0, 0],
    pixDims: [1, 1, 2, 3, 1, 0, 0, 0],
    affine: [
      [-1, 0, 0, -10],
      [0, -2, 0, -20],
      [0, 0, 3, 30],
      [0, 0, 0, 1],
    ],
    datatypeCode: 4,
    numBitsPerVoxel: 16,
    littleEndian: true,
    sform_code: 2,
    description: '',
    vox_offset: 175,
    imgBytes: 48,
  },
  mha: {
    dims: [3, 4, 3, 2, 1, 1, 1, 1],
    pixDims: [1, 1, 2, 3, 1, 0, 0, 0],
    affine: [
      [-1, -0, -0, -10],
      [-0, -2, -0, -20],
      [0, 0, 3, 30],
      [0, 0, 0, 1],
    ],
    datatypeCode: 4,
    numBitsPerVoxel: 16,
    littleEndian: true,
    sform_code: 0,
    description: '',
    vox_offset: 170,
    imgBytes: 48,
  },
}

describe('volume reader headers', () => {
  for (const [name, load] of Object.entries(fixtures)) {
    test(name, async () => {
      expect(summary(await load())).toEqual(expected[name])
    })
  }
  // The fixture's frame scale factor is 2.
  test.each([
    [6, 20, 40],
    [7, 20, 40],
    [6, 0, 2], // no calibration in the file
  ])('ecat type %d with calibration %d', (type, calibration, scale) => {
    const voxel = (i: number): number => i - 12
    const { img } = ecat.read(ecatFile(calibration, type, voxel))
    expect([...new Float32Array(img as ArrayBuffer)]).toEqual(
      ramp(24).map((i) => voxel(i) * scale),
    )
  })

  test('ecat frames past the 31 of the first directory', () => {
    const dv = new DataView(new ArrayBuffer(67 * 512))
    const directory = (block: number, header: number[], frames: number[]) => {
      const at = (block - 1) * 512
      header.forEach((v, i) => {
        dv.setInt32(at + i * 4, v)
      })
      frames.forEach((v, i) => {
        dv.setInt32(at + 20 + i * 16, v)
      })
    }
    const blocks = ramp(31).map((i) => 3 + 2 * i)
    dv.setInt32(0, 1296127058)
    dv.setInt16(50, 7)
    dv.setFloat32(144, 20)
    directory(2, [0, 65, 0, 31], blocks)
    directory(65, [30, 2, 2, 1], [66])
    ;[...blocks, 66].forEach((block, i) => {
      const at = (block - 1) * 512
      ;[6, 0, 1, 1, 1].forEach((v, j) => {
        dv.setUint16(at + j * 2, v)
      })
      dv.setFloat32(at + 26, i % 2 ? 0.125 : 0.5)
      dv.setInt16(at + 512, 100)
    })
    const values = ramp(32).map((i) => (i % 2 ? 250 : 1000))
    const read = () => {
      const { hdr, img } = ecat.read(dv.buffer as ArrayBuffer)
      return [hdr.dims[4], ...new Float32Array(img as ArrayBuffer)]
    }
    expect(read()).toEqual([32, ...values])
    dv.setInt32(516, 2) // a full directory can be the last
    expect(read()).toEqual([31, ...values.slice(0, 31)])
    // A directory with room left still links on; its spare entry is stale.
    directory(2, [1, 65, 0, 30], blocks)
    directory(65, [29, 2, 2, 2], [blocks[30], 66])
    expect(read()).toEqual([32, ...values])
    dv.setInt32(64 * 512 + 4, 65) // links to itself
    expect(read).toThrow('directory is damaged')
  })

  // ITK ends a detached header with the `data file` line, without a blank line
  // and possibly without a newline.
  const nhdr = (...fields: string[]): ArrayBuffer =>
    enc.encode(
      [
        'NRRD0004',
        'type: uchar',
        'dimension: 3',
        'sizes: 4 3 2',
        'encoding: raw',
        ...fields,
        'data file: a.raw',
      ].join('\n'),
    ).buffer as ArrayBuffer

  test('nrrd detached header without a trailing blank line', async () => {
    const voxels = new Uint8Array(ramp(24))
    const { hdr, img } = await nrrd.read(nhdr(), 'a.nhdr', voxels.buffer)
    expect(hdr.dims.slice(0, 4)).toEqual([3, 4, 3, 2])
    expect(new Uint8Array(img as ArrayBuffer)).toEqual(voxels)
  })

  test('nrrd in microns says so', async () => {
    const fields = [
      'space: right-anterior-superior',
      'space directions: (1000,0,0) (0,1000,0) (0,0,1000)',
      'space units: "microns" "microns" "microns"',
    ]
    const { hdr } = await nrrd.read(
      nhdr(...fields),
      'a.nhdr',
      enc.encode('x'.repeat(24)).buffer as ArrayBuffer,
    )
    expect([hdr.pixDims[1], hdr.xyzt_units]).toEqual([1000, 11])
  })

  test('nrrd 2D time series has frames, not slices', async () => {
    const fields = [
      'space dimension: 2',
      'space directions: (2,0) (0,3) none',
      'space origin: (10,20)',
      'space units: "mm" "mm"',
      'kinds: domain domain time',
      'units: "" "" "ms"',
    ]
    const { hdr } = await nrrd.read(
      nhdr(...fields),
      'a.nhdr',
      new ArrayBuffer(24),
    )
    expect(hdr.dims.slice(0, 5)).toEqual([4, 4, 3, 1, 2])
    expect(hdr.pixDims.slice(1, 4)).toEqual([2, 3, 1])
    expect(hdr.affine.slice(0, 2).map((row) => Math.abs(row[3]))).toEqual([
      10, 20,
    ])
    expect(hdr.xyzt_units).toBe(16 | 2)
  })

  test('nrrd attached header with CRLF line endings', async () => {
    const out = await readNrrd('\r\n')
    // Ten line breaks, each a byte longer.
    expect(summary(out)).toEqual({ ...expected.nrrd, vox_offset: 185 })
    expect([...new Int16Array(out.img as ArrayBuffer)]).toEqual(ramp(24))
  })

  test('nrrd attached header without a blank line is rejected', async () => {
    const file = enc.encode(
      'NRRD0004\ntype: uchar\nsizes: 2 2 1\nencoding: raw\n',
    )
    await expect(nrrd.read(file.buffer as ArrayBuffer)).rejects.toThrow(
      'could not parse header',
    )
  })

  test('nrrd line skip is rejected', async () => {
    await expect(
      nrrd.read(nhdr('line skip: 1'), 'a.nhdr', new ArrayBuffer(30)),
    ).rejects.toThrow('unsupported line skip')
  })

  test.each([
    ['byte skip: x', 'invalid byte skip'],
    ['byte skip: -2', 'invalid byte skip'],
    ['byte skip: 1.5', 'invalid byte skip'],
    ['line skip: x', 'unsupported line skip'],
    ['encoding: gzip\nbyte skip: -1', 'requires raw encoding'],
  ])('nrrd rejects %s', async (field, message) => {
    await expect(
      nrrd.read(nhdr(field), 'a.nhdr', new ArrayBuffer(30)),
    ).rejects.toThrow(message)
  })

  test.each([5, -1])('nrrd byte skip %d', async (skip) => {
    const voxels = new Uint8Array(ramp(24))
    const paired = concat(new Uint8Array(5).fill(99), voxels)
    const { img } = await nrrd.read(
      nhdr(`byte skip: ${skip}`),
      'a.nhdr',
      paired,
    )
    expect(new Uint8Array(img as ArrayBuffer)).toEqual(voxels)
  })

  test('mha without TransformMatrix is axis-aligned', async () => {
    const { hdr } = await readMha(false)
    expect(hdr.affine).toEqual((await readMha(true)).hdr.affine)
  })

  test.each([
    ['um', 11, 1, -10],
    ['cm', 10, 10, -100],
  ])('mha in %s', async (unit, xyzt, spacing, originX) => {
    const { hdr } = await readMhaSpatial([
      `DistanceUnits=${unit}`, // MetaIO needs no spaces
      'Offset =  10 20  30',
    ])
    expect([hdr.xyzt_units, hdr.pixDims[1], hdr.affine[0][3]]).toEqual([
      xyzt,
      spacing,
      originX,
    ])
  })

  // MetaIO aliases and their precedence (metaObject.cxx M_Read), whatever the line order.
  test('mha reads Rotation and Origin aliases with MetaIO precedence', async () => {
    const oblique = 'TransformMatrix = 0 1 0 -1 0 0 0 0 1'
    const want = (await readMhaSpatial([oblique, 'Offset = 10 20 30'])).hdr
      .affine
    expect(want[0][1]).toBe(2)
    const alias = await readMhaSpatial([
      'Rotation = 0 1 0 -1 0 0 0 0 1',
      'Origin = 10 20 30',
    ])
    expect(alias.hdr.affine).toEqual(want)
    const ranked = await readMhaSpatial([
      oblique,
      'Rotation = 1 0 0 0 1 0 0 0 1',
      'Origin = 10 20 30',
      'Offset = 1 2 3',
    ])
    expect(ranked.hdr.affine).toEqual(want)
  })

  test('mha reads ASCII voxels and colour channels', async () => {
    const text = [
      'ObjectType = Image',
      'NDims = 2',
      'DimSize = 2 1',
      'ElementSpacing = 1 1',
      'BinaryData = False',
      'BinaryDataByteOrderMSB = True',
      'ElementType = MET_SHORT',
      'ElementDataFile = LOCAL',
      '-1 258\n',
    ].join('\n')
    const gray = await mha.read(enc.encode(text).buffer as ArrayBuffer)
    expect([...new Int16Array(gray.img as ArrayBuffer)]).toEqual([-1, 258])
    const rgb = text
      .replace('MET_SHORT', 'MET_UCHAR\nElementNumberOfChannels = 3')
      .replace('-1 258', '1 2 3 4 5 6')
    const color = await mha.read(enc.encode(rgb).buffer as ArrayBuffer)
    expect(color.hdr.datatypeCode).toBe(128)
    expect([...new Uint8Array(color.img as ArrayBuffer)]).toEqual([
      1, 2, 3, 4, 5, 6,
    ])
  })

  test.each([
    2, -1,
  ])('mhd skips a data file prefix: HeaderSize %d', async (n) => {
    const text = [
      'ObjectType = Image',
      'DimSize = 2 1',
      `HeaderSize = ${n}`,
      'ElementType = MET_UCHAR',
      'ElementDataFile = a.raw\n',
    ].join('\n')
    const { img } = await mha.read(
      enc.encode(text).buffer as ArrayBuffer,
      'a.mhd',
      Uint8Array.of(99, 98, 1, 2).buffer,
    )
    expect([...new Uint8Array(img as ArrayBuffer)]).toEqual([1, 2])
    // Short embedded voxels: the header must not make up the difference.
    const short = enc.encode(`${text.replace('a.raw', 'LOCAL')}1`)
    expect(mha.read(short.buffer as ArrayBuffer)).rejects.toThrow('truncated')
  })

  test('mha reads a 2D TransformMatrix as NDims x NDims', async () => {
    const { hdr } = await readMhaSpatial(
      ['TransformMatrix = 0 1 1 0', 'Offset = 10 20'],
      ['NDims = 2', 'DimSize = 4 3', 'ElementSpacing = 1 2'],
    )
    expect(hdr.affine).toEqual([
      [-0, -2, -0, -10],
      [-1, -0, -0, -20],
      [0, 0, 1, 0],
      [0, 0, 0, 1],
    ])
  })

  test('mha reads the spatial 3x3 block of a 4D TransformMatrix', async () => {
    const { hdr } = await readMhaSpatial(
      ['TransformMatrix = 0 1 0 0 -1 0 0 0 0 0 1 0 0 0 0 1'],
      ['NDims = 4', 'DimSize = 4 3 2 1', 'ElementSpacing = 1 2 3 1'],
    )
    expect(hdr.affine).toEqual(
      (await readMhaSpatial(['TransformMatrix = 0 1 0 -1 0 0 0 0 1'])).hdr
        .affine,
    )
  })
})

test('a Fortran-ordered npy opens as its C-ordered twin', async () => {
  // -1 reads as a NaN in a float view, which may not keep its bits.
  const cOrder = ramp(24).map((v) => BigInt(v - 1))
  const fOrder = ramp(24).map(
    (i) => cOrder[12 * (i % 2) + 4 * ((i >> 1) % 3) + Math.floor(i / 6)],
  )
  const c = await npy.read(npyFile('<i8', new BigInt64Array(cOrder)))
  const f = await npy.read(npyFile('<i8', new BigInt64Array(fOrder), 'True'))
  expect(f.hdr.dims).toEqual(c.hdr.dims)
  expect([...new BigInt64Array(f.img as ArrayBuffer)]).toEqual(cOrder)
})

test('mif: a detached header without END reads its data file from the offset', async () => {
  const head = (type: string, file: string) =>
    concat(
      enc.encode(
        `mrtrix image\ndim: 3,1,1\nvox: 1,1,1\nlayout: +0,+1,+2\ndatatype: ${type}\nfile: ${file}\n`,
      ),
    )
  const voxels = async (type: string, file: string, data: number[]) => {
    const paired = concat(new Uint8Array(data))
    const { img } = await mif.read(head(type, file), 'a.mih', paired)
    return [...new Uint8Array(img as ArrayBuffer)]
  }
  expect(await voxels('UInt8', 'a.dat 2', [91, 92, 7, 8, 9])).toEqual([7, 8, 9])
  expect(
    await voxels('UInt8', 'a.dat 0\nfile: a.dat 3', [1, 2, 3, 4, 5, 6]),
  ).toEqual([1, 2, 3])
  expect(await voxels('Bit', 'a.dat', [0b10100000])).toEqual([1, 0, 1])
  await expect(voxels('UInt8', 'a.dat', [7])).rejects.toThrow('truncated')
})
