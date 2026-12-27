import { expect, test } from 'bun:test'
import { decode, encode } from 'cbor-x'
import NiiVue, { writeVolume } from '@/index'
import { documentFile, serveDevImages } from '@/testing/headless'
import type { ChunkedVolumeSource } from '@/volume/ChunkedVolumeSource'
import { createNiftiArray, volumeTR } from '@/volume/utils'

const MM = 2
const UM = 3

/** The same 4 mm block at [10, 20, 30] mm, stated in mm or in um. */
function block(code: number, frames = 1): Uint8Array<ArrayBuffer> {
  const u = code === UM ? 1000 : 1
  const affine = [u, 0, 0, 10 * u, 0, u, 0, 20 * u, 0, 0, u, 30 * u, 0, 0, 0, 1]
  const img = new Uint8Array(64 * frames).fill(1)
  const units = code | 16 // ms, to see the temporal bits kept
  const bytes = createNiftiArray([4, 4, 4], [u, u, u], affine, 2, img, units)
  const view = new DataView(bytes.buffer)
  view.setInt16(40, frames > 1 ? 4 : 3, true)
  view.setInt16(48, frames, true)
  view.setFloat32(268, 10 * u, true) // qoffset_x
  return bytes as Uint8Array<ArrayBuffer>
}
const file = (code: number, frames = 1) => ({
  url: new File([block(code, frames)], `${code}.nii`),
})
const viewer = () => new NiiVue({ backend: 'webgl2' })

/** Unit code, extents, voxel size and origin of each volume. */
const placed = (nv: NiiVue) =>
  nv.volumes.map((v) => ({
    unit: v.hdr.xyzt_units,
    box: [...v.extentsMin, ...v.extentsMax],
    pixDims: v.pixDimsRAS?.slice(1),
    origin: v.hdr.affine.slice(0, 3).map((row) => row[3]),
    qoffsetX: v.hdr.qoffset_x,
  }))
const at = (code: number) => {
  const u = code === UM ? 1000 : 1
  return {
    unit: code | 16,
    box: [9.5, 19.5, 29.5, 13.5, 23.5, 33.5].map((v) => v * u),
    pixDims: [u, u, u],
    origin: [10 * u, 20 * u, 30 * u],
    qoffsetX: 10 * u,
  }
}

test('a volume takes the unit of the scene it joins, in either order', async () => {
  for (const [base, other] of [
    [MM, UM],
    [UM, MM],
  ]) {
    const together = viewer()
    await together.loadVolumes([file(base), file(other)])
    expect(placed(together)).toEqual([at(base), at(base)])

    const source = viewer()
    await source.loadVolumes([file(other)])
    const nv = viewer()
    await nv.loadVolumes([file(base)])
    await nv.addVolume(source.volumes[0])
    expect(placed(nv)).toEqual([at(base), at(base)])
    expect(placed(source)).toEqual([at(other)]) // shares the header it loaded

    // Reset returns to the converted pose, and the saved file states its unit.
    await nv.applyVolumeTransform(1, {
      translation: [5, 0, 0],
      rotation: [0, 0, 0],
      scale: [2, 1, 1],
    })
    await nv.resetVolumeAffine(1)
    expect(placed(nv)[1]).toEqual(at(base))
    const saved = await nv.saveVolume({ volumeByIndex: 1 })
    const reopened = viewer()
    await reopened.loadVolumes([
      { url: new File([saved as Uint8Array<ArrayBuffer>], 'saved.nii') },
    ])
    expect(placed(reopened)).toEqual([at(base)])
  }
})

test('a volume without a unit is labelled with the unit of its scene', async () => {
  const blank = block(UM)
  blank[123] = 16 // ms, no spatial unit
  const server = serveDevImages({ '/blank.nii': blank })
  try {
    const url = server.url('/blank.nii')
    const source = viewer()
    await source.loadVolumes([{ url }])
    const nv = viewer()
    await nv.loadVolumes([source.volumes[0]])
    nv.createEmptyDrawing()
    expect(placed(nv)).toEqual([{ ...at(UM), unit: 16 }]) // alone: as it is

    await nv.addVolume(file(UM))
    await nv.addVolume(file(MM))
    expect(placed(nv)).toEqual([at(UM), at(UM), at(UM)])
    expect(placed(source)[0].unit).toBe(16) // shares the header it loaded
    const drawing = await nv.saveVolume({ isSaveDrawing: true })
    expect((drawing as Uint8Array)[123]).toBe(UM | 16)

    // The blank file alone: its link states the unit it was given.
    await nv.removeVolume(2)
    await nv.removeVolume(1)
    for (const linkData of [false, true]) {
      const back = viewer()
      await back.loadDocument(documentFile(nv.serializeDocument({ linkData })))
      expect(placed(back)).toEqual([at(UM)])
    }
  } finally {
    server.stop()
  }
})

test('a reopened document keeps the unit it was saved in', async () => {
  const server = serveDevImages({ '/mm.nii': block(MM), '/um.nii': block(UM) })
  try {
    const nv = viewer()
    await nv.loadVolumes([
      { url: server.url('/mm.nii') },
      { url: server.url('/um.nii') },
    ])
    // The um file alone, still in mm: its link states um.
    await nv.removeVolume(0)
    for (const linkData of [false, true]) {
      const back = viewer()
      await back.loadDocument(documentFile(nv.serializeDocument({ linkData })))
      expect(placed(back)).toEqual([at(MM)])
    }

    // A volume added while the document loads takes the document's unit.
    const back = viewer()
    const loading = back.loadDocument(
      documentFile(nv.serializeDocument({ linkData: true })),
    )
    await back.addVolume(file(UM))
    await loading
    expect(placed(back)).toEqual([at(MM), at(MM)])
  } finally {
    server.stop()
  }
})

test('deferred frames and drawings follow a converted volume', async () => {
  const nv = viewer()
  await nv.loadVolumes([file(MM)])
  await nv.addVolume({ ...file(UM, 3), limitFrames4D: 1 })
  await nv.loadDeferred4DVolumes(nv.volumes[1].id as string)
  expect(nv.volumes[1].nFrame4D).toBe(3)
  expect(placed(nv)[1]).toEqual(at(MM))
  expect(await nv.loadDrawing(file(UM).url)).toBe(true)
})

const stream = (code: number): ChunkedVolumeSource => {
  const u = code === UM ? 1000 : 1
  return {
    levels: [{ level: 0, shape: [8, 8, 8], spacing: [u, u, u] }],
    datatypeCode: 2,
    xyztUnits: code | 8,
    fetchChunk: async ({ texDims: [x, y, z] }) => new Uint8Array(x * y * z),
  }
}

test('the handle of a streamed volume converted on add is converted too', async () => {
  const nv = viewer()
  await nv.loadVolumes([file(MM)])
  const handle = await nv.loadChunkedVolume(stream(UM), { coarseFloor: false })
  nv.setCrosshairPos([5.5, 1.5, 3.5])
  expect(handle.focus.map((v) => +v.toFixed(3))).toEqual([0.75, 0.25, 0.5])
  const { hdr, pixDimsRAS, originalAffine } = handle.volume
  expect(hdr.pixDims.slice(1, 4)).toEqual([1, 1, 1])
  expect(pixDimsRAS?.slice(1)).toEqual([1, 1, 1])
  expect(originalAffine?.[0][0]).toBe(1)
})

test('a volume added while a streamed background is pending takes its unit', async () => {
  const descriptor = { kind: 'k', url: 'https://x/a' }
  const saved = viewer()
  await saved.loadChunkedVolume(stream(MM), { coarseFloor: false, descriptor })
  const bytes = saved.serializeDocument()
  const other = viewer()
  await other.loadVolumes([file(UM)])
  const nv = viewer()
  let added: Promise<unknown> | undefined
  // Fires just after the document replaces the scene.
  nv.addEventListener('annotationChanged', () => {
    added ??= nv.addVolume(other.volumes[0]) // ready before the stream
  })
  await nv.loadDocument(documentFile(bytes), {
    resolveSource: async () => stream(MM),
  })
  await added
  expect(nv.volumes.map((v) => v.hdr.affine[0][0])).toEqual([1, 1])
})

test('an IWI file, which states no unit, is saved and read in mm and seconds', async () => {
  const nv = viewer()
  await nv.loadVolumes([file(UM, 2)])
  const { hdr, img } = nv.volumes[0]
  hdr.pixDims[4] = 2000 // block() states ms
  const { buffer } = img as Uint8Array<ArrayBuffer>
  const saved = await writeVolume('x.iwi.cbor', hdr, buffer.slice(-128))
  // ITK-Wasm's layout, with whole numbers as the CBOR floats (fb) it needs.
  const iwi = decode(new Uint8Array(saved))
  expect(Array.from(iwi.direction, (v: number) => v + 0)).toEqual([
    -1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1,
  ])
  expect(iwi.origin).toEqual([-10, -20, 30, 0])
  expect(Buffer.from(saved).toString('latin1')).toContain('spacing\x84\xfb')
  const url = new File([saved], 'x.iwi.cbor')
  for (const scene of [MM, UM]) {
    const back = viewer()
    await back.loadVolumes([file(scene), { url }])
    expect(placed(back)[1].box).toEqual(at(scene).box)
    expect(volumeTR(back.volumes[1])).toBe(2)
  }
})

test('a 2D uint16 slice saved as IWI keeps its place and scaled values', async () => {
  const affine = [1, 0, 0, 10, 0, 1, 0, 20, 0, 0, 1, 30, 0, 0, 0, 1]
  const voxels = new Uint16Array(16).fill(1000)
  const img = new Uint8Array(voxels.buffer)
  const bytes = createNiftiArray([4, 4, 1], [1, 1, 1], affine, 512, img, MM)
  const nv = viewer()
  await nv.loadVolumes([{ url: new File([new Uint8Array(bytes)], 's.nii') }])
  const { hdr } = nv.volumes[0]
  hdr.dims[0] = 2
  for (const [slope, value] of [
    [1, 1000],
    [0.5, 476],
  ]) {
    hdr.scl_slope = slope
    hdr.scl_inter = slope === 1 ? 0 : -24
    const saved = await writeVolume('x.iwi.cbor', hdr, voxels.slice().buffer)
    const back = viewer()
    await back.loadVolumes([{ url: new File([saved], 'x.iwi.cbor') }])
    expect(back.volumes[0].img?.[0]).toBe(value)
    expect(back.volumes[0].extentsMin).toEqual(nv.volumes[0].extentsMin)
  }
  // Float32 cannot hold a scaled uint32.
  hdr.datatypeCode = 768
  hdr.scl_inter = 0
  const { buffer } = new Uint32Array(16).fill(2 ** 24 + 1)
  const wide = await writeVolume('x.iwi.cbor', hdr, buffer)
  expect(decode(new Uint8Array(wide)).data[0]).toBe(2 ** 23 + 0.5)
})

/** A uint8 image as ITK-Wasm writes it: `direction` holds each axis in LPS. */
async function openItk(
  size: number[],
  spacing: number[],
  origin: number[],
  direction: number[],
) {
  const itk = encode({
    imageType: {
      dimension: size.length,
      componentType: 'uint8',
      pixelType: 'Scalar',
      components: 1,
    },
    size,
    spacing,
    origin,
    direction: new Float64Array(direction),
    data: new Uint8Array(size.reduce((a, b) => a * b)),
  })
  const nv = viewer()
  await nv.loadVolumes([{ url: new File([new Uint8Array(itk)], 'x.iwi.cbor') }])
  return nv.volumes[0]
}

test('4D and 2D ITK-Wasm images keep their geometry', async () => {
  // x runs along +A, y along +L; bytes as itkwasm-image-io 1.6.1 writes them.
  const series = await openItk(
    [4, 4, 4, 2],
    [1, 2, 3, 1.5],
    [-10, -20, 30, 0],
    [0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
  )
  expect(series.hdr.affine.map((row) => row.map((v) => v + 0))).toEqual([
    [0, -2, 0, 10],
    [1, 0, 0, 20],
    [0, 0, 3, 30],
    [0, 0, 0, 1],
  ])
  const slice = await openItk([4, 4], [1, 2], [-10, -20], [0, -1, 1, 0])
  expect([...slice.extentsMin, ...slice.extentsMax]).toEqual([
    3, 19.5, -0.5, 11, 23.5, 0.5,
  ])
})
