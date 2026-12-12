import { NiiDataType } from '@/NVConstants'
import type { NIFTIHeader, NVImage } from '@/NVTypes'

/** Minimal IMSC Allen Atlas sidecar fixture (2x2 tile grid, 4 channels, 3 Z slices). */
export const ALLEN_ATLAS_SIDECAR = {
  width: 4,
  height: 4,
  channels: 4,
  channel_names: ['DNA', 'ACTB', 'FBL', 'LMNB1'],
  rows: 2,
  cols: 2,
  tiles: 3,
  tile_width: 2,
  tile_height: 2,
  atlas_width: 4,
  atlas_height: 4,
  pixel_size_x: 1,
  pixel_size_y: 1,
  pixel_size_z: 2.9,
  images: [
    { name: 'a_0.png', channels: [0, 1, 2] },
    { name: 'a_1.png', channels: [3] },
  ],
}

/** Minimal valid NIfTI-1 header for unit tests. */
export function makeNiftiHeader(
  overrides: Partial<NIFTIHeader> = {},
): NIFTIHeader {
  return {
    littleEndian: true,
    dim_info: 0,
    dims: [3, 4, 4, 4, 1, 1, 1, 1],
    pixDims: [1, 1, 1, 1, 1, 0, 0, 0],
    intent_p1: 0,
    intent_p2: 0,
    intent_p3: 0,
    intent_code: 0,
    datatypeCode: NiiDataType.DT_FLOAT32,
    numBitsPerVoxel: 32,
    slice_start: 0,
    vox_offset: 352,
    scl_slope: 1,
    scl_inter: 0,
    slice_end: 0,
    slice_code: 0,
    xyzt_units: 10,
    cal_max: 0,
    cal_min: 0,
    slice_duration: 0,
    toffset: 0,
    description: '',
    aux_file: '',
    qform_code: 0,
    sform_code: 1,
    quatern_b: 0,
    quatern_c: 0,
    quatern_d: 0,
    qoffset_x: 0,
    qoffset_y: 0,
    qoffset_z: 0,
    affine: [
      [1, 0, 0, 0],
      [0, 1, 0, 0],
      [0, 0, 1, 0],
      [0, 0, 0, 1],
    ],
    intent_name: '',
    magic: 'n+1',
    ...overrides,
  }
}

/** Minimal RAS-ordered NVImage stub with consistent dims, strides, and header. */
export function makeMockVolume(
  overrides: Partial<NVImage> = {},
  dims: [number, number, number] = [4, 4, 4],
): NVImage {
  const [nx, ny, nz] = dims
  const nVox = nx * ny * nz
  return {
    name: 'test',
    id: 'vol1',
    hdr: makeNiftiHeader({ dims: [3, nx, ny, nz, 1, 1, 1, 1] }),
    img: new Float32Array(nVox),
    dims: [3, nx, ny, nz],
    nVox3D: nVox,
    extentsMin: [0, 0, 0],
    extentsMax: [nx, ny, nz],
    calMin: 0,
    calMax: 1,
    calMinNeg: Number.NaN,
    calMaxNeg: Number.NaN,
    robustMin: 0,
    robustMax: 1,
    globalMin: 0,
    globalMax: 1,
    colormap: 'gray',
    colormapNegative: '',
    isColormapInverted: false,
    colormapLabel: null,
    colormapType: 0,
    frame4D: 0,
    dimsRAS: [3, nx, ny, nz],
    pixDimsRAS: [1, 1, 1, 1],
    img2RASstep: [1, nx, nx * ny],
    img2RASstart: [0, 0, 0],
    permRAS: [1, 2, 3],
    ...overrides,
  } as unknown as NVImage
}
