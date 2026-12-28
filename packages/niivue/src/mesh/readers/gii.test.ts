import { describe, expect, test } from 'bun:test'
import { read } from './gii'

function makeGii(
  frames: {
    dataType:
      | 'NIFTI_TYPE_UINT8'
      | 'NIFTI_TYPE_INT32'
      | 'NIFTI_TYPE_FLOAT32'
      | 'NIFTI_TYPE_FLOAT64'
    bytes: Uint8Array
    nvert: number
  }[],
): ArrayBuffer {
  const parts = [
    '<?xml version="1.0" encoding="UTF-8"?>\n',
    `<GIFTI Version="1.0" NumberOfDataArrays="${frames.length}">\n`,
  ]
  for (const f of frames) {
    const b64 = Buffer.from(f.bytes).toString('base64')
    parts.push(
      `<DataArray Intent="NIFTI_INTENT_TIME_SERIES" DataType="${f.dataType}" ArrayIndexingOrder="RowMajorOrder" Dimensionality="1" Dim0="${f.nvert}" Encoding="Base64Binary" Endian="LittleEndian"><Data>${b64}</Data></DataArray>\n`,
    )
  }
  parts.push('</GIFTI>\n')
  const encoded = new TextEncoder().encode(parts.join(''))
  return encoded.buffer.slice(
    encoded.byteOffset,
    encoded.byteOffset + encoded.byteLength,
  )
}

describe('gii scalar concatenation', () => {
  test('preserves multi-frame order and all scalar data types', async () => {
    const u8 = new Uint8Array([1, 2, 3])
    const i32 = new Int32Array([-10, 0, 42])
    const f32 = new Float32Array([1.5, -2.25, 3.75])
    const f64 = new Float64Array([10.5, 20.25, -30.125])
    const buf = makeGii([
      { dataType: 'NIFTI_TYPE_UINT8', bytes: u8, nvert: 3 },
      {
        dataType: 'NIFTI_TYPE_INT32',
        bytes: new Uint8Array(i32.buffer),
        nvert: 3,
      },
      {
        dataType: 'NIFTI_TYPE_FLOAT32',
        bytes: new Uint8Array(f32.buffer),
        nvert: 3,
      },
      {
        dataType: 'NIFTI_TYPE_FLOAT64',
        bytes: new Uint8Array(f64.buffer),
        nvert: 3,
      },
    ])
    const res = await read(buf, 3)
    expect(Array.from(res.scalars ?? [])).toEqual([
      1, 2, 3, -10, 0, 42, 1.5, -2.25, 3.75, 10.5, 20.25, -30.125,
    ])
  })

  test('preserves single-frame float32 read without copying', async () => {
    const f32 = new Float32Array([0.5, 1.5, 2.5, 3.5])
    const buf = makeGii([
      {
        dataType: 'NIFTI_TYPE_FLOAT32',
        bytes: new Uint8Array(f32.buffer),
        nvert: 4,
      },
    ])
    const res = await read(buf, 4)
    expect(Array.from(res.scalars ?? [])).toEqual([0.5, 1.5, 2.5, 3.5])
  })
})

test('reads labels in CDATA or plain text, attributes in any order', async () => {
  const label = (key: number, name: string) =>
    `<Label${key ? ` Alpha="1" Key="${key}"` : '\n\tKey="0" Alpha="0"'} Red="1" Green="0" Blue="0">${name}</Label>`
  const data = Buffer.from(Int32Array.from([0, 1, 2]).buffer).toString('base64')
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<GIFTI Version="1.0" NumberOfDataArrays="1">
<LabelTable>${label(0, '<![CDATA[Lobules [I-IV] Left]]>')}${label(1, 'Left_I_IV')}${label(2, 'Crus I &amp; II')}</LabelTable>
<DataArray Intent="NIFTI_INTENT_LABEL" DataType="NIFTI_TYPE_INT32" ArrayIndexingOrder="RowMajorOrder" Dimensionality="1" Dim0="3" Encoding="Base64Binary" Endian="LittleEndian"><Data>${data}</Data></DataArray>
</GIFTI>`
  const buffer = new TextEncoder().encode(xml).buffer as ArrayBuffer
  const { colormapLabel } = await read(buffer, 3)
  expect(colormapLabel).toMatchObject({
    labels: ['Lobules [I-IV] Left', 'Left_I_IV', 'Crus I & II'],
  })
})
