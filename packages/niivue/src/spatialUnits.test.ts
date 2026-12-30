import { expect, test } from 'bun:test'
import { decode, encode } from 'cbor-x'
import { createAnnotation } from '@/annotation'
import NiiVue, { writeVolume } from '@/index'
import type { NVDocumentData } from '@/NVDocument'
import { documentFile, serveDevImages } from '@/testing/headless'
import type { ChunkedVolumeSource } from '@/volume/ChunkedVolumeSource'
import { createNiftiArray, exportHeader, volumeTR } from '@/volume/utils'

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
/** A blank image of `size` voxels, the first at x. */
const grid = (dims: number[], size: number, x: number, code: number) => {
  const [nx, ny, nz] = dims
  const affine = [size, 0, 0, x, 0, size, 0, 0, 0, 0, size, 0, 0, 0, 0, 1]
  const img = new Uint8Array(nx * ny * nz)
  const sizes = [size, size, size]
  const bytes = createNiftiArray([nx, ny, nz], sizes, affine, 2, img, code)
  return { url: new File([new Uint8Array(bytes)], `${nx}-${code}.nii`) }
}
const viewer = () => new NiiVue({ backend: 'webgl2' })

/** Export unit, extents, voxel size, origin and qform offset of each volume. */
const placed = (nv: NiiVue) =>
  nv.volumes.map((v) => ({
    saves: v.spatialUnit,
    header: v.hdr.xyzt_units & 7,
    box: [...v.extentsMin, ...v.extentsMax].map((x) => +x.toFixed(4)),
    pixDims: v.pixDimsRAS?.slice(1).map((x) => +x.toFixed(6)),
    origin: v.hdr.affine.slice(0, 3).map((row) => +row[3].toFixed(4)),
    qoffsetX: +v.hdr.qoffset_x.toFixed(4),
  }))
/** block() in the scene: in mm, whatever unit its file states. */
const at = (code?: number) => ({
  saves: code,
  header: code ? MM : 0,
  box: [9.5, 19.5, 29.5, 13.5, 23.5, 33.5],
  pixDims: [1, 1, 1],
  origin: [10, 20, 30],
  qoffsetX: 10,
})
/** Origin x, spacing, qoffset_x, unit byte and time step of NIfTI bytes. */
const stated = (bytes: unknown) => {
  const { buffer, byteOffset, byteLength } = bytes as Uint8Array
  const view = new DataView(buffer, byteOffset, byteLength)
  const f = (o: number) => +view.getFloat32(o, true).toFixed(3)
  return {
    x: f(292),
    dx: f(80),
    dt: f(92),
    qx: f(268),
    units: view.getUint8(123),
  }
}

test('a scene is in mm in either load order; each volume saves its own unit', async () => {
  for (const codes of [
    [MM, UM],
    [UM, MM],
  ]) {
    const source = viewer()
    await source.loadVolumes([file(codes[1])])
    const nv = viewer()
    await nv.loadVolumes([file(codes[0])])
    await nv.addVolume(source.volumes[0])
    expect(placed(nv)).toEqual(codes.map(at))

    // The bytes themselves: reopening would hide a reader and writer that
    // make opposite mistakes.
    const um = codes.indexOf(UM)
    await nv.applyVolumeTransform(um, {
      translation: [1, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    })
    const dt = stated(block(UM)).dt
    expect(stated(await nv.saveVolume({ volumeByIndex: um }))).toEqual({
      x: 11000,
      dx: 1000,
      dt,
      qx: 11000,
      units: UM | 16,
    })
    expect(stated(await nv.saveVolume({ volumeByIndex: 1 - um }))).toEqual({
      x: 10,
      dx: 1,
      dt,
      qx: 10,
      units: MM | 16,
    })
    expect(nv.volumes[um].hdr.affine[0][3]).toBeCloseTo(11, 4)
    await nv.resetVolumeAffine(um)
    expect(placed(nv)[um]).toEqual(at(UM))
    expect(placed(source)).toEqual([at(codes[1])]) // shares the header it loaded

    // The scene stays in mm without its first volume.
    await nv.removeVolume(0)
    expect(placed(nv)).toEqual([at(codes[1])])
  }
})

/** `block(UM)` with its unit dropped, as nibabel writes a mask. */
const blank = () => {
  const bytes = block(UM)
  bytes[123] = 16 // ms, no spatial unit
  return bytes
}

test('a mask without a unit takes that of an image of its size, in either order', async () => {
  const mask = () => ({ url: new File([blank()], 'mask.nii') })
  for (const files of [
    [file(UM), mask()],
    [mask(), file(UM)],
  ]) {
    const nv = viewer()
    await nv.loadVolumes([files[0]])
    await nv.addVolume(files[1])
    expect(placed(nv)).toEqual([at(UM), at(UM)])
  }

  // Dims, then voxel size, only suggest a unit: a volume in the same place
  // corrects it, in a drawing and in another viewer's copy too.
  const cube = [2, 2, 2]
  for (const spacing of [0.002, 5]) {
    const nv = viewer()
    await nv.loadVolumes([grid(cube, 5, 50, 0), grid(cube, spacing, 0, MM)])
    nv.createEmptyDrawing()
    const mm = nv.volumes[0].hdr.pixDims[1] / 5
    const ring = [0, 5, 10].map((x) => ({ x: x * mm, y: (x % 10) * mm }))
    const shape = {
      type: 'rectangle' as const,
      start: { x: 0, y: 0 },
      end: { x: 10 * mm, y: 5 * mm },
    }
    const drawnOn = {
      ...createAnnotation(1, 'g', 0, 50 * mm, [{ outer: ring, holes: [] }]),
      shape,
    }
    nv.addAnnotation(drawnOn)
    nv.selectAnnotation(drawnOn.id)
    const updates: string[][] = []
    nv.addEventListener('annotationChanged', (e) =>
      updates.push(e.detail.updated),
    )
    nv.pan2Dxyzmm = [50 * mm, 0, 0, 2]
    const copy = viewer()
    await copy.loadVolumes([])
    await copy.addVolume(nv.volumes[0])
    for (const v of [nv, copy]) {
      await v.addVolume(grid(cube, 5, 50, UM))
      expect(v.volumes[0].hdr.affine[0][3]).toBeCloseTo(0.05, 6)
      const saved = stated(await v.saveVolume({ volumeByIndex: 0 }))
      expect([saved.units & 7, saved.dx, saved.x]).toEqual([UM, 5, 50])
    }
    // What was placed on the background stays there.
    expect(nv.annotations[0].slicePosition).toBeCloseTo(0.05, 6)
    expect(nv.annotations[0].polygons[0].outer[2].x).toBeCloseTo(0.01, 6)
    expect(nv.pan2Dxyzmm[0]).toBeCloseTo(0.05, 6)
    expect(updates).toEqual([[drawnOn.id]])
    const handles = nv.model._annotationSelection?.controlPoints ?? []
    expect(Math.max(...handles.map((p) => p.x))).toBeCloseTo(0.01, 6)
    const drawn = stated(await nv.saveVolume({ isSaveDrawing: true }))
    expect([drawn.units & 7, drawn.dx, drawn.x]).toEqual([UM, 5, 50])
  }
})

test('an image of unknown unit stays uncalibrated beside others', async () => {
  const other = grid([3, 3, 3], 2, 0, 0)
  for (const files of [
    [file(UM), other],
    [other, file(UM)],
  ]) {
    const nv = viewer()
    await nv.loadVolumes(files)
    const i = files.indexOf(other)
    const back = viewer()
    await back.loadDocument(documentFile(nv.serializeDocument()))
    for (const v of [nv, back]) {
      expect(v.volumes[i].spatialUnit).toBeUndefined()
      const saved = stated(await v.saveVolume({ volumeByIndex: i }))
      expect([saved.units & 7, saved.dx]).toEqual([0, 2])
    }
  }
})

test('a drawing is saved in the unit of the image it was drawn on', async () => {
  const nv = viewer()
  await nv.loadVolumes([file(UM)])
  nv.createEmptyDrawing()
  await nv.addVolume(file(MM))
  const saved = stated(await nv.saveVolume({ isSaveDrawing: true }))
  expect([saved.units & 7, saved.dx, saved.x]).toEqual([UM, 1000, 10000])
  for (const url of [file(MM).url, file(UM).url, new File([blank()], 'm.nii')])
    expect(await nv.loadDrawing(url)).toBe(true)

  // Moving a different-dims background with the same affine does not shift the drawing.
  const dv = viewer()
  await dv.loadVolumes([grid([2, 2, 2], 1, 0, MM), grid([3, 2, 2], 1, 0, MM)])
  dv.createEmptyDrawing()
  await dv.moveVolumeToBottom(1)
  await dv.applyVolumeTransform(0, {
    translation: [10, 0, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
  })
  expect(stated(await dv.saveVolume({ isSaveDrawing: true })).x).toBe(0)
})

test('a document keeps geometry in mm and each unit, twice over', async () => {
  const server = serveDevImages({
    '/mm.nii': block(MM),
    '/um.nii': block(UM),
    '/blank.nii': blank(),
  })
  try {
    for (const linkData of [false, true]) {
      let nv = viewer()
      await nv.loadVolumes([
        { url: server.url('/mm.nii') },
        { url: server.url('/um.nii') },
      ])
      await nv.removeVolume(0)
      await nv.addVolume({ url: server.url('/blank.nii') })
      for (let i = 0; i < 2; i++) {
        const back = viewer()
        await back.loadDocument(
          documentFile(nv.serializeDocument({ linkData })),
        )
        expect(placed(back)).toEqual([at(UM), at(UM)])
        expect(stated(await back.saveVolume()).x).toBe(10000)
        nv = back
      }
    }
  } finally {
    server.stop()
  }
})

test('a document from before v12 is converted from the unit of its scene', async () => {
  const nv = viewer()
  await nv.loadVolumes([file(MM)])
  const doc = decode(nv.serializeDocument()) as NVDocumentData
  doc.version = 11
  // Its um background was removed: the header left is mm data stated in um.
  const [vol] = doc.volumes ?? []
  if (!vol.data) throw new Error('not embedded')
  delete vol.spatialUnit
  const { affine, pixDims, qoffset_x, xyzt_units } = exportHeader({
    ...nv.volumes[0],
    spatialUnit: UM,
  })
  Object.assign(vol.data.hdr, { affine, pixDims, qoffset_x, xyzt_units })
  doc.scene = { ...doc.scene, pan2Dxyzmm: [500, 0, 0, 2] }
  const ring = [0, 1000, 2000].map((x) => ({ x, y: x === 1000 ? 1000 : 0 }))
  doc.annotations = [
    {
      ...createAnnotation(1, 'g', 0, 31000, [{ outer: ring, holes: [] }]),
      stats: { area: 1e6, min: 0, mean: 0, max: 0, stdDev: 0, length: 2000 },
    },
  ]
  const back = viewer()
  await back.loadDocument(documentFile(encode(doc)))
  expect(placed(back)).toEqual([at(UM)])
  expect([...back.model.scene.pan2Dxyzmm]).toEqual([0.5, 0, 0, 2])
  const [a] = back.annotations
  expect(a.slicePosition).toBeCloseTo(31, 6)
  expect(a.polygons[0].outer[2].x).toBeCloseTo(2, 6)
  expect(a.stats?.area).toBeCloseTo(1, 6)
  expect(a.stats?.length).toBeCloseTo(2, 6)
  // Left out of the document as defaults, which were um there.
  expect(back.annotationBrushRadius).toBeCloseTo(0.002, 9)
  expect(back.volumeCinematic.aoRadiusMM).toBeCloseTo(0.012, 9)
})

test('a mesh in um is placed in mm, and its document keeps the unit', async () => {
  const obj =
    'v 10000 20000 30000\nv 11000 20000 30000\nv 10000 21000 30000\nf 1 2 3\n'
  const nv = viewer()
  await nv.loadVolumes([file(UM)])
  await nv.loadMeshes([{ url: new File([obj], 'm.obj'), spatialUnit: 'um' }])
  const back = viewer()
  await back.loadDocument(documentFile(nv.serializeDocument()))
  for (const [mesh] of [nv.meshes, back.meshes]) {
    expect(mesh.spatialUnit).toBe('um')
    expect(mesh.extentsMax[0]).toBeCloseTo(11, 4)
    expect(mesh.positions[1]).toBeCloseTo(20, 4)
  }

  // Changing export unit via setMesh embeds a linked mesh instead of reloading
  // the source file in the new unit.
  const server = serveDevImages({ '/m.obj': new TextEncoder().encode(obj) })
  try {
    const nv = viewer()
    await nv.loadMeshes([{ url: server.url('/m.obj'), spatialUnit: 'um' }])
    const restored = viewer()
    await restored.loadDocument(documentFile(nv.serializeDocument()))
    for (const linked of [nv, restored]) {
      await linked.setMesh(0, { spatialUnit: 'mm' })
      const reloaded = viewer()
      await reloaded.loadDocument(
        documentFile(linked.serializeDocument({ linkData: true })),
      )
      expect(reloaded.meshes[0].spatialUnit).toBe('mm')
      expect(reloaded.meshes[0].extentsMax[0]).toBeCloseTo(11, 4)
    }
  } finally {
    server.stop()
  }

  // The default radius shrinks for a tract in um, but does not grow for one in m.
  const vtk =
    '# vtk DataFile Version 3.0\ntract\nASCII\nDATASET POLYDATA\nPOINTS 2 float\n0 0 0\n100 0 0\nLINES 1 3\n2 0 1\n'
  for (const [spatialUnit, radius] of [
    ['um', 0.0005],
    ['m', 0.5],
  ] as const) {
    const tv = viewer()
    await tv.loadMeshes([{ url: new File([vtk], 't.vtk'), spatialUnit }])
    expect(tv.meshes[0].tractOptions?.fiberRadius).toBeCloseTo(radius, 6)
  }
})

test('deferred frames follow a converted volume', async () => {
  const nv = viewer()
  await nv.loadVolumes([{ ...file(UM, 3), limitFrames4D: 1 }])
  await nv.loadDeferred4DVolumes(nv.volumes[0].id)
  expect(nv.volumes[0].nFrame4D).toBe(3)
  expect(placed(nv)).toEqual([at(UM)])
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

test('a streamed volume and its handle are in mm', async () => {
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

test('an IWI file, which states no unit, is saved and read in mm and seconds', async () => {
  const nv = viewer()
  await nv.loadVolumes([file(UM, 2)])
  const { img } = nv.volumes[0]
  const hdr = exportHeader(nv.volumes[0]) // in um, as a caller's raw header is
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
  const back = viewer()
  await back.loadVolumes([{ url }])
  expect(placed(back)[0].box).toEqual(at().box)
  expect(volumeTR(back.volumes[0])).toBe(2)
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
