// Test fixture, not exported from index.ts.

/**
 * A little-endian NIfTI-1 (vox_offset 352, magic 'n+1') of `dims`, uint8 unless
 * `datatype` is 4 (int16), followed by `data`. `pixdim` starts at pixdim[0]; the
 * sform (row-major 3x4) and scl_slope are written only when given.
 */
export function nifti1(
  dims: readonly number[],
  data: Uint8Array | Int16Array = new Uint8Array(0),
  {
    datatype = 2,
    pixdim = [0, 1, 1, 1],
    srow,
    slope,
  }: {
    datatype?: 2 | 4
    pixdim?: readonly number[]
    srow?: readonly number[]
    slope?: number
  } = {},
): ArrayBuffer {
  const out = new Uint8Array(352 + data.byteLength)
  out.set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), 352)
  const view = new DataView(out.buffer)
  view.setInt32(0, 348, true)
  for (const [i, d] of [dims.length, ...dims].entries())
    view.setInt16(40 + 2 * i, d, true)
  view.setInt16(70, datatype, true)
  view.setInt16(72, datatype === 4 ? 16 : 8, true)
  for (const [i, d] of pixdim.entries()) view.setFloat32(76 + 4 * i, d, true)
  view.setFloat32(108, 352, true)
  if (slope !== undefined) view.setFloat32(112, slope, true)
  if (srow) {
    view.setInt16(254, 1, true) // sform_code
    for (const [i, v] of srow.entries()) view.setFloat32(280 + 4 * i, v, true)
  }
  view.setUint32(344, 0x00312b6e, true)
  return out.buffer
}
