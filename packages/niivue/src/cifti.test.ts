import { expect, test } from 'bun:test'
import { NIFTI2, NIFTIEXTENSION } from 'nifti-reader-js'
import NiiVue, { readCifti } from './index'
import { volumeLabelCentroid } from './view/legendCentroids'

const surface = `<BrainModel IndexOffset="0" IndexCount="2" ModelType="CIFTI_MODEL_TYPE_SURFACE"
  BrainStructure="CIFTI_STRUCTURE_CORTEX_LEFT" SurfaceNumberOfVertices="3">
  <VertexIndices>2 0</VertexIndices></BrainModel>`
const volume = `<Volume VolumeDimensions="2,2,2">
  <TransformationMatrixVoxelIndicesIJKtoXYZ MeterExponent="-6">
  -2000 0 0 90000 0 2000 0 -126000 0 0 2000 -72000 0 0 0 1
  </TransformationMatrixVoxelIndicesIJKtoXYZ></Volume>
  <BrainModel IndexOffset="2" IndexCount="1" ModelType="CIFTI_MODEL_TYPE_VOXELS"
    BrainStructure="CIFTI_STRUCTURE_THALAMUS_LEFT"><VoxelIndicesIJK>1 0 1</VoxelIndicesIJK></BrainModel>`

function file(axis: string, models: string, values: number[], intent: number) {
  const xml = new TextEncoder().encode(`<CIFTI Version="2"><Matrix>${axis}
    <MatrixIndicesMap AppliesToMatrixDimension="1" IndicesMapToDataType="CIFTI_INDEX_TYPE_BRAIN_MODELS">
    ${models}</MatrixIndicesMap></Matrix></CIFTI>`)
  const size = Math.ceil((xml.length + 8) / 16) * 16
  const hdr = new NIFTI2()
  hdr.magic = 'n+2'
  hdr.littleEndian = true
  hdr.dims = [6, 1, 1, 1, 1, 2, values.length / 2, 1]
  hdr.datatypeCode = 4
  hdr.numBitsPerVoxel = 16
  hdr.intent_code = intent
  hdr.scl_slope = intent === 3002 ? 0.5 : 1
  hdr.scl_inter = intent === 3002 ? -1 : 0
  hdr.addExtension(new NIFTIEXTENSION(size, 32, xml.buffer, true))
  hdr.vox_offset = 544 + size
  return new File(
    [hdr.toArrayBuffer(true), new Int16Array(values)],
    'dense.nii',
  )
}

test('a scaled series scatters by grayordinate before limiting frames', async () => {
  const url = file(
    `<MatrixIndicesMap AppliesToMatrixDimension="0" IndicesMapToDataType="CIFTI_INDEX_TYPE_SERIES"
    NumberOfSeriesPoints="2" SeriesStart="10" SeriesStep="20" SeriesExponent="-1" SeriesUnit="SECOND"/>`,
    volume + surface,
    [2, 4, 6, 8, 10, 12],
    3002,
  )
  const nv = new NiiVue()
  await nv.loadVolumes([{ url, limitFrames4D: 1 }])
  const v = nv.volumes[0]
  expect(v.hdr.affine[0]).toEqual([-2, 0, 0, 90])
  expect(v.hdr.pixDims.slice(1, 5)).toEqual([2, 2, 2, 2])
  expect(v.img).toEqual(new Float32Array([0, 0, 0, 0, 0, 4, 0, 0]))
  expect(v.nTotalFrame4D).toBe(2)
  const gii = new File(
    [
      `<?xml version="1.0"?><GIFTI Version="1.0" NumberOfDataArrays="2">
    <MetaData><MD><Name>AnatomicalStructurePrimary</Name><Value>CortexLeft</Value></MD></MetaData>
    <DataArray Intent="NIFTI_INTENT_POINTSET" DataType="NIFTI_TYPE_FLOAT32" Dimensionality="2" Dim0="3" Dim1="3" Encoding="ASCII"><Data>0 0 0 1 0 0 0 1 0</Data></DataArray>
    <DataArray Intent="NIFTI_INTENT_TRIANGLE" DataType="NIFTI_TYPE_INT32" Dimensionality="2" Dim0="1" Dim1="3" Encoding="ASCII"><Data>0 1 2</Data></DataArray></GIFTI>`,
    ],
    'left.surf.gii',
  )
  await nv.loadMeshes({ url: gii, layers: [{ url }] })
  expect(Array.from(nv.meshes[0].layers[0].values)).toEqual([
    2,
    NaN,
    0,
    3,
    NaN,
    1,
  ])
  const restored = new NiiVue()
  await restored.loadDocument(
    new File([nv.serializeDocument() as Uint8Array<ArrayBuffer>], 'a.nvd'),
  )
  await restored.addMeshLayer(0, { url })
  expect(restored.meshes[0].layers).toHaveLength(2)
  const dense = await readCifti(await url.arrayBuffer())
  expect(dense.volume(1)?.img?.[5]).toBe(5)
  expect(dense.volume(1)?.hdr.toffset).toBe(3)
  expect(() => dense.surface('CortexRight', 3)).toThrow('matching surface')
})

test('only complete surfaces can use implicit vertex order', async () => {
  const load = (size: number) =>
    file(
      `<MatrixIndicesMap AppliesToMatrixDimension="0" IndicesMapToDataType="CIFTI_INDEX_TYPE_SCALARS">
      <NamedMap><MapName>A</MapName></NamedMap><NamedMap><MapName>B</MapName></NamedMap>
    </MatrixIndicesMap>`,
      `<BrainModel IndexOffset="0" IndexCount="2" ModelType="CIFTI_MODEL_TYPE_SURFACE"
      BrainStructure="CIFTI_STRUCTURE_CORTEX_LEFT" SurfaceNumberOfVertices="${size}"/>`,
      [1, 2, 3, 4],
      3006,
    )
      .arrayBuffer()
      .then(readCifti)
  const dense = await load(2)
  expect(Array.from(dense.surface('CortexLeft', 2, 1).values)).toEqual([2, 4])
  await expect(load(3)).rejects.toThrow('Invalid or unsupported')
})

test('each label map keeps its own names, sparse keys and alpha', async () => {
  const maps = ['A', 'B']
    .map(
      (name, i) => `<NamedMap><MapName>${name} &amp; C</MapName>
    <LabelTable><Label Key="42" Red="${i}" Green="0" Blue="0" Alpha="0.5">${name}</Label></LabelTable></NamedMap>`,
    )
    .join('')
  const url = file(
    `<MatrixIndicesMap AppliesToMatrixDimension="0" IndicesMapToDataType="CIFTI_INDEX_TYPE_LABELS">${maps}</MatrixIndicesMap>`,
    surface,
    [42, 0, 0, 42],
    3007,
  )
  const dense = await readCifti(await url.arrayBuffer())
  expect(dense.volume()).toBeNull()
  const layer = dense.surface('CortexLeft', 3, 1)
  expect(layer.name).toBe('B & C')
  expect(layer.colormapLabel?.labels).toEqual(['B'])
  expect(layer.colormapLabel?.lut).toEqual(
    new Uint8ClampedArray([255, 0, 0, 128]),
  )
  expect(Array.from(layer.values)).toEqual([42, NaN, 0])
})

test('a visible label zero does not claim unmapped voxels', async () => {
  const map = `<NamedMap><MapName>A</MapName><LabelTable>
    <Label Key="0" Red="1" Green="0" Blue="0" Alpha="1">Red</Label></LabelTable></NamedMap>`
  const nv = new NiiVue()
  await nv.loadVolumes([
    {
      url: file(
        `<MatrixIndicesMap AppliesToMatrixDimension="0" IndicesMapToDataType="CIFTI_INDEX_TYPE_LABELS">${map}${map}</MatrixIndicesMap>`,
        surface + volume,
        [0, 0, 0, 0, 0, 0],
        3007,
      ),
      limitFrames4D: 1,
    },
  ])
  const v = nv.volumes[0]
  expect(Array.from(v.img ?? []).filter(Number.isNaN)).toHaveLength(7)
  expect(volumeLabelCentroid(v, 'Red')).toEqual([88, -126, -70])
  expect(v.colormapLabel?.lut[3]).toBe(255)
  const restored = new NiiVue()
  await restored.loadDocument(
    new File([nv.serializeDocument() as Uint8Array<ArrayBuffer>], 'a.nvd'),
  )
  expect(restored.volumes[0].colormapLabel?.lut[3]).toBe(255)
  expect(v.nTotalFrame4D).toBe(1) // no other maps to defer: each has its own table
})
