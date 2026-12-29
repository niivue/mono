import { expect, spyOn, test } from 'bun:test'
import NiiVue from '@/index'
import * as NVDocument from '@/NVDocument'
import type { NVImage } from '@/NVTypes'
import { baseEntries, buildTiff } from '@/volume/tiffBuilders'
import { createNiftiArray } from '@/volume/utils'

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
// Same 3x2x2 grid, x reversed: voxel i sits where the background's 2 - i does.
const FLIP_X = [-1, 0, 0, 2, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

const nii = (affine: number[], img: Uint8Array, name = 'd.nii') =>
  new File([createNiftiArray([3, 2, 2], [1, 1, 1], affine, 2, img)], name)
const firstVoxel = () => Uint8Array.from({ length: 12 }, (_, i) => +(i === 0))

async function viewer(affine = IDENTITY): Promise<NiiVue> {
  const nv = new NiiVue({ backend: 'webgl2' })
  await nv.loadVolumes([{ url: nii(affine, new Uint8Array(12), 'b.nii') }])
  return nv
}

/** A File whose reads wait for `gate`; volumes are read by slice. */
function slowFile(bytes: BlobPart, gate: Promise<void>): File {
  class SlowBlob extends Blob {
    override async arrayBuffer() {
      await gate
      return super.arrayBuffer()
    }
  }
  return new (class extends File {
    override slice(start?: number, end?: number) {
      return new SlowBlob([super.slice(start, end)])
    }
  })([bytes], 'slow.nii')
}

test('equalDimsFlippedAffine_remapsByPosition', async () => {
  const nv = await viewer()
  expect(await nv.loadDrawing(nii(FLIP_X, firstVoxel()))).toBe(true)
  expect(Array.from(nv.drawingVolume?.img as Uint8Array).indexOf(1)).toBe(2)
})

test('flat2DImage_loadsADrawingSavedOnItsGrid', async () => {
  // ITK leaves both the third dim and the slice column 0.
  const flat = [...IDENTITY]
  flat[10] = 0
  const img = Uint8Array.of(0, 1, 0, 0, 0, 0)
  const bytes = createNiftiArray([3, 2, 1], [1, 1, 1], flat, 2, img)
  new DataView(bytes.buffer, bytes.byteOffset).setInt16(46, 0, true) // dim[3]
  const file = new File([bytes], 'd.nii')
  const nv = new NiiVue({ backend: 'webgl2' })
  await nv.loadVolumes([{ url: file }])
  expect(await nv.loadDrawing(file)).toBe(true)
  expect(Array.from(nv.drawingVolume?.img as Uint8Array)).toEqual([...img])
})

test('flat2DImage_refusesANaNAffineMaskOfAnotherSpacing', async () => {
  const flat = (dx: number, affine: number[]) => {
    const img = Uint8Array.of(0, 1, 0, 0, 0, 0)
    const bytes = createNiftiArray([3, 2, 1], [dx, 1, 1], affine, 2, img)
    return new File([bytes], 'd.nii')
  }
  const nv = new NiiVue({ backend: 'webgl2' })
  await nv.loadVolumes([{ url: flat(2, [2, ...IDENTITY.slice(1)]) }])
  const nan = [-1, -1, NaN, 0, 0, NaN, NaN, 0, 0, NaN, NaN, NaN, 0, 0, 0, 1]
  expect(await nv.loadDrawing(flat(1, nan))).toBe(false)
})

test('equalDimsNoSpatialTransform_keepsIndexCopy', async () => {
  // Background 7 voxels off in y, so no affine the raw file might be given
  // matches it: only the index-copy branch loads this.
  const offset = [...IDENTITY]
  offset[7] = 7
  const nv = await viewer(offset)
  // A raw label array: qform and sform codes 0, so its affine is meaningless.
  const raw = new Uint8Array(
    createNiftiArray([3, 2, 2], [1, 1, 1], FLIP_X, 2, firstVoxel()),
  )
  new DataView(raw.buffer).setInt16(254, 0, true) // sform_code
  expect(await nv.loadDrawing(new File([raw], 'raw.nii'))).toBe(true)
  expect(Array.from(nv.drawingVolume?.img as Uint8Array).indexOf(1)).toBe(0)
})

test('unknownOrientation_drawingFitsTheImageAndItsSavedCopy', async () => {
  // A TIFF is stored top row first, centred on a fraction of a voxel.
  const tiff = buildTiff({
    entries: baseEntries(3, 2, 8),
    blocks: [Uint8Array.of(1, 0, 0, 0, 0, 0)],
  })
  const image = new File([tiff], 'image.tif')
  const nv = new NiiVue({ backend: 'webgl2' })
  await nv.loadVolumes([{ url: image }])

  const download = spyOn(NVDocument, 'downloadBlob').mockImplementation(
    () => {},
  )
  const save = async (filename: string, isSaveDrawing: boolean) => {
    await nv.saveVolume({ filename, isSaveDrawing })
    return new File([download.mock.lastCall?.[0] as Blob], filename)
  }
  expect(await nv.loadDrawing(image)).toBe(true)
  // An assigned bitmap can be a view, and Buffer's slice does not copy.
  const drawn = nv.drawingVolume as NVImage
  const img = Buffer.from([9, ...(drawn.img as Uint8Array)]).subarray(1)
  nv.drawingVolume = { ...drawn, img }
  const drawings = [
    image, // a mask can itself be a picture
    await save('d.nii', true),
    await save('d.iwi.cbor', true),
  ]
  const copy = await save('copy.nii', false)
  download.mockRestore()

  const placed = async (drawing: File) => {
    nv.closeDrawing()
    expect(await nv.loadDrawing(drawing)).toBe(true)
    return Array.from(nv.drawingVolume?.img as Uint8Array).indexOf(1)
  }
  for (const drawing of drawings) expect(await placed(drawing)).toBe(3)
  await nv.loadVolumes([{ url: copy }])
  expect(nv.volumes[0].isOrientationUnknown).toBe(true)
  for (const drawing of drawings.slice(0, 2))
    expect(await placed(drawing)).toBe(3)
})

test('noSpatialTransformOtherDims_refused', async () => {
  const nv = await viewer()
  const raw = new Uint8Array(
    createNiftiArray([3, 2, 1], [1, 1, 1], IDENTITY, 2, new Uint8Array(6)),
  )
  const view = new DataView(raw.buffer)
  view.setInt16(252, 0, true) // qform_code
  view.setInt16(254, 0, true) // sform_code
  expect(await nv.loadDrawing(new File([raw], 'raw.nii'))).toBe(false)
  expect(nv.drawingVolume).toBeNull()
})

test.each([
  'closeDrawing',
  'destroy',
] as const)('%sWhileFileIsRead_pendingLoadInstallsNothing', async (end) => {
  const nv = await viewer()
  let release = () => {}
  const gate = new Promise<void>((r) => {
    release = r
  })
  const bytes = createNiftiArray(
    [3, 2, 2],
    [1, 1, 1],
    IDENTITY,
    2,
    firstVoxel(),
  )
  const pending = nv.loadDrawing(slowFile(bytes, gate))
  nv[end]() // the pane moved on
  release()
  expect(await pending).toBe(false)
  expect(nv.drawingVolume).toBeNull()
  expect(nv.drawIsEnabled).toBe(false)
})

test('cancelDrawingLoadWhileFileIsRead_keepsTheCurrentDrawing', async () => {
  const nv = await viewer()
  nv.createEmptyDrawing()
  const current = nv.drawingVolume
  let release = () => {}
  const gate = new Promise<void>((r) => {
    release = r
  })
  const bytes = createNiftiArray(
    [3, 2, 2],
    [1, 1, 1],
    IDENTITY,
    2,
    firstVoxel(),
  )
  const generation = nv.drawingGeneration
  const pending = nv.loadDrawing(slowFile(bytes, gate))
  expect(nv.drawingGeneration).toBe(generation + 1)
  nv.cancelDrawingLoad()
  release()
  expect(await pending).toBe(false)
  expect(nv.drawingVolume).toBe(current)
})

test('newBackgroundWhileFileIsRead_pendingLoadInstallsNothing', async () => {
  const nv = await viewer()
  let release = () => {}
  const gate = new Promise<void>((r) => {
    release = r
  })
  const bytes = createNiftiArray(
    [3, 2, 2],
    [1, 1, 1],
    IDENTITY,
    2,
    firstVoxel(),
  )
  const pending = nv.loadDrawing(slowFile(bytes, gate))
  await nv.loadVolumes([{ url: nii(IDENTITY, new Uint8Array(12), 'c.nii') }])
  release()
  expect(await pending).toBe(false)
  expect(nv.drawingVolume).toBeNull()
})

test('drawingLabelledInAnotherUnit_loadsOnTheGridItCopied', async () => {
  // The background states mm; the drawing copied its affine but says um.
  const nv = await viewer()
  const bytes = new Uint8Array(await nii(IDENTITY, firstVoxel()).arrayBuffer())
  bytes[123] = 3 // xyzt_units
  expect(await nv.loadDrawing(new File([bytes], 'd.nii'))).toBe(true)
  expect(Array.from(nv.drawingVolume?.img as Uint8Array).indexOf(1)).toBe(0)
})
