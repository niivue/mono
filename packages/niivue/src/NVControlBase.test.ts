import { describe, expect, spyOn, test } from 'bun:test'
import * as nifti from 'nifti-reader-js'
import { computeAnnotationStats } from './annotation/stats'
import NiiVue from './index'
import * as NVMesh from './mesh/NVMesh'
import { SLICE_TYPE } from './NVConstants'
import NVControlBase from './NVControlBase'
import * as NVDocument from './NVDocument'
import type { NVImage, NVMesh as NVMeshType } from './NVTypes'
import { makeAnnotation, rectRing } from './testing/annotationFixtures'
import { documentFile, niftiBytes } from './testing/headless'
import { createNiftiArray } from './volume/utils'
import { NVWorker } from './workers/NVWorker'

describe('NVControlBase under bun test', () => {
  test('the package entry loads and constructs without a canvas', () => {
    const nv = new NiiVue()
    expect(nv).toBeInstanceOf(NVControlBase)
    expect(nv.volumes).toEqual([])
  })

  test('ruler size setters keep NaN and negatives out of the model', () => {
    const nv = new NiiVue()
    nv.rulerTickGap = Number.NaN
    nv.rulerTickLength = -3
    nv.rulerFontSize = Number.POSITIVE_INFINITY
    nv.rulerWidth = -6
    nv.rulerTickWidth = Number.NaN
    expect([
      nv.rulerTickGap,
      nv.rulerTickLength,
      nv.rulerFontSize,
      nv.rulerWidth,
      nv.rulerTickWidth,
    ]).toEqual([12, 0, 0, 0, 0])
  })

  test('worker bridges take their main-thread path', () => {
    expect(NVWorker.isSupported()).toBe(false)
  })

  test('updateMeshPositions refits the scene only when asked', async () => {
    const mesh = (x: number) => {
      const positions = Float32Array.from([x, 0, 0, x + 1, 1, 0, x, 1, 1])
      return {
        kind: 'mesh',
        positions,
        ...NVMesh.meshExtents(positions),
      } as unknown as NVMeshType
    }
    const nv = new NiiVue()
    await nv.addMesh(mesh(0))
    await nv.addMesh(mesh(0))
    const moved = mesh(9).positions
    nv.updateMeshPositions(1, moved)
    expect([nv.meshes[1].extentsMax[0], nv.model.extentsMax[0]]).toEqual([1, 1])
    nv.updateMeshPositions(1, undefined, { isExtentsUpdated: true })
    expect([...nv.meshes[1].extentsMin]).toEqual([9, 0, 0])
    expect([...nv.model.extentsMin, ...nv.model.extentsMax]).toEqual([
      0, 0, 0, 10, 1, 1,
    ])
  })

  test('loadMeshes rejects on unreadable meshes and emits meshLoaded only for meshes the model accepts', async () => {
    const load = spyOn(NVMesh, 'loadMesh').mockImplementation(async (opts) => {
      if (opts.url === 'bad') throw new Error('unreadable')
      return {
        url: opts.url,
        positions: new Float32Array(3),
        extentsMin: [0, 0, 0],
        extentsMax: [1, 1, 1],
      } as unknown as NVMeshType
    })
    const nv = new NiiVue()
    const emitted: NVMeshType[] = []
    nv.addEventListener('meshLoaded', (e) => emitted.push(e.detail.mesh))
    try {
      // A read failure during Promise.all rejects before any mesh is added.
      await expect(
        nv.loadMeshes([{ url: 'a' }, { url: 'bad' }, { url: 'b' }]),
      ).rejects.toThrow('unreadable')
      expect(emitted).toEqual([])
      expect(nv.meshes).toEqual([])

      // When all meshes load, meshLoaded fires with the exact added objects;
      // a null return from model.addMesh (superseded) emits nothing.
      const addSpy = spyOn(nv.model, 'addMesh').mockImplementation(
        async (m) => {
          if ('url' in m && m.url === 'skip') return null
          const mesh = m as NVMeshType
          nv.model.meshes.push(mesh)
          return mesh
        },
      )
      try {
        await nv.loadMeshes([{ url: 'a' }, { url: 'skip' }, { url: 'b' }])
      } finally {
        addSpy.mockRestore()
      }
      const [a, b] = nv.model.getMeshes()
      expect(emitted.map((m) => m.url)).toEqual(['a', 'b'])
      expect(emitted[0]).toBe(a)
      expect(emitted[1]).toBe(b)
    } finally {
      load.mockRestore()
    }
  })
})

describe('2D rotate and flip state', () => {
  test('constructor options set all three; defaults are unturned and unflipped', () => {
    const state = (nv: NiiVue) => [
      nv.rotation2D,
      nv.isFlipped2DHorizontal,
      nv.isFlipped2DVertical,
    ]
    expect(state(new NiiVue())).toEqual([0, false, false])
    expect(
      state(
        new NiiVue({
          rotation2D: 180,
          isFlipped2DHorizontal: true,
          isFlipped2DVertical: true,
        }),
      ),
    ).toEqual([180, true, true])
    expect(new NiiVue({ rotation2D: 30 }).rotation2D).toBe(0)
  })

  test('setters store, round and emit the bare key', () => {
    const nv = new NiiVue()
    const seen: [string, unknown][] = []
    nv.addEventListener('change', (e) =>
      seen.push([e.detail.property, e.detail.value]),
    )
    nv.rotation2D = -90
    nv.isFlipped2DHorizontal = true
    nv.isFlipped2DVertical = true
    nv.rotation2D = 45
    expect(nv.model.layout).toMatchObject({
      rotation2D: 90,
      isFlipped2DHorizontal: true,
      isFlipped2DVertical: true,
    })
    expect(seen).toEqual([
      ['rotation2D', 270],
      ['isFlipped2DHorizontal', true],
      ['isFlipped2DVertical', true],
      ['rotation2D', 90],
    ])
  })
})

describe('broadcastTo', () => {
  const peer = () => {
    const nv = new NiiVue()
    nv.model.extentsMin = [0, 0, 0]
    nv.model.extentsMax = [100, 100, 100]
    return nv
  }
  const sync = (nv: NiiVue) => {
    nv['_syncDirty'] = true
    nv['_sync']()
  }
  const link = (a: NiiVue, b: NiiVue) => {
    a.broadcastTo(b, { crosshair: true })
    b.broadcastTo(a, { crosshair: true })
    sync(a)
    sync(b)
  }

  // A linked peer redrawing for another reason (a cine frame, a load) used to
  // push its unchanged crosshair over a newer move made in the other pane.
  test("a peer's redraw does not undo a newer crosshair move", () => {
    const a = peer()
    const b = peer()
    link(a, b)
    a.model.scene.crosshairPos = [0.5, 0.5, 0.6]
    sync(b)
    expect(Array.from(a.model.scene.crosshairPos)).toEqual([0.5, 0.5, 0.6])
    sync(a)
    expect(b.model.scene.crosshairPos[2]).toBeCloseTo(0.6, 6)
  })

  // A peer that received a move must not echo it back: converted through its
  // own grid, the echo lands a little off (here float32 rounding; across CT and
  // PT grids, slices away) and overwrites the move it came from.
  test('a received move is not broadcast back', () => {
    const a = peer()
    const b = peer()
    link(a, b)
    const moved = [0.5, 0.5, 0.6]
    a.model.scene.crosshairPos = moved
    sync(a)
    sync(b)
    expect(a.model.scene.crosshairPos).toBe(moved)
  })

  // B and C both received A's move, so each knows the other has it.
  test('three linked viewers follow a move back and keep a newer one', () => {
    const [a, b, c] = [peer(), peer(), peer()]
    const all = [a, b, c]
    for (const nv of all)
      nv.broadcastTo(
        all.filter((other) => other !== nv),
        { crosshair: true },
      )
    for (const nv of all) sync(nv)
    const move = (nv: NiiVue, z: number) => {
      nv.model.scene.crosshairPos = [0.5, 0.5, z]
    }
    const z = () => all.map((nv) => nv.model.scene.crosshairPos[2])
    for (const [x, y] of [
      [b, c],
      [c, b],
    ]) {
      // X last sent Y 0.5: back there from A's 0.75 is a move all the same.
      move(a, 0.75)
      sync(a)
      move(x, 0.5)
      sync(x)
      expect(z()).toEqual([0.5, 0.5, 0.5])
      // X's redraw does not send A's move over Y's newer one.
      move(a, 0.75)
      sync(a)
      move(y, 0.5)
      sync(x)
      sync(y)
      expect(z()).toEqual([0.5, 0.5, 0.5])
    }
  })

  // A resized scene box (an overlay added) keeps the crosshair's mm, but the
  // float32 round trip shifts it by ~1e-5 mm: that is not a move to send over
  // a newer one in the other pane.
  test("rounding from a resized box does not undo a peer's move", () => {
    const a = peer()
    const b = peer()
    link(a, b)
    const mm = a.model.scene2mm(a.model.scene.crosshairPos)
    a.model.extentsMin = [-37.3, -41.7, -29.9]
    a.model.extentsMax = [113.1, 119.3, 131.7]
    a.model.scene.crosshairPos = a.model.mm2scene(mm)
    b.model.scene.crosshairPos = [0.5, 0.5, 0.6]
    sync(a)
    sync(b)
    expect(b.model.scene.crosshairPos[2]).toBeCloseTo(0.6, 6)
  })

  // Removing a pane's last volume leaves the inverted box _setupPivot3D sets.
  test("an emptied pane's redraw does not undo a peer's move", () => {
    const a = peer()
    const b = peer()
    link(a, b)
    a.model._setupPivot3D()
    sync(a)
    sync(b)
    b.model.scene.crosshairPos = [0.5, 0.5, 0.6]
    sync(a)
    sync(b)
    expect(b.model.scene.crosshairPos[2]).toBeCloseTo(0.6, 6)
  })

  // NaN !== NaN, so an unchanged NaN crosshair used to count as a move on
  // every redraw and overwrite the peer's newer one.
  test("an unchanged NaN crosshair does not undo a peer's move", () => {
    const a = peer()
    const b = peer()
    link(a, b)
    a.model.scene.crosshairPos = [Number.NaN, 0.5, 0.5]
    sync(a)
    b.model.scene.crosshairPos = [0.5, 0.5, 0.6]
    sync(a)
    expect(b.model.scene.crosshairPos[2]).toBeCloseTo(0.6, 6)
  })

  test('a crosshair-only receipt keeps a pending pan for the next peer', () => {
    const a = peer()
    const b = peer()
    const c = peer()
    a.broadcastTo(b, { crosshair: true })
    b.broadcastTo(c, { '2d': true })
    sync(a)
    sync(b)
    b.model.scene.pan2Dxyzmm = new Float32Array([0, 10, 0, 1])
    // A's own pan changes too, but crosshair-only sync does not send it.
    a.model.scene.pan2Dxyzmm = new Float32Array([0, 20, 0, 1])
    a.model.scene.crosshairPos = [0.5, 0.5, 0.6]
    // A synced pan is announced, as the setter does ('slices' plans re-plan).
    const seen: string[] = []
    c.addEventListener('change', (e) => seen.push(e.detail.property))
    sync(a)
    sync(b)
    expect(c.model.scene.pan2Dxyzmm[1]).toBe(10)
    expect(seen).toContain('pan2Dxyzmm')
  })

  test('a synced sliceType is announced, as the setter does', () => {
    const a = peer()
    const b = peer()
    a.broadcastTo(b, { sliceType: true })
    const seen: unknown[] = []
    b.addEventListener('sliceTypeChange', (e) => seen.push(e.detail.sliceType))
    a.model.layout.sliceType = SLICE_TYPE.CORONAL
    sync(a)
    expect(b.model.layout.sliceType).toBe(SLICE_TYPE.CORONAL)
    expect(seen).toEqual([SLICE_TYPE.CORONAL])
  })

  // An affine change moves the crosshair in mm without changing its fraction.
  test('an affine change moves the linked crosshair to the same world point', async () => {
    const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
    const vol = () =>
      new File(
        [
          createNiftiArray(
            [2, 2, 2],
            [1, 1, 1],
            identity,
            2,
            new Uint8Array(8),
          ),
        ],
        'small.nii',
      )
    const a = new NiiVue()
    const b = new NiiVue()
    await a.loadVolumes([{ url: vol() }])
    await b.loadVolumes([{ url: vol() }])
    a.broadcastTo(b, { crosshair: true })
    sync(a)
    await a.setVolumeAffine(0, [
      [1, 0, 0, 10],
      [0, 1, 0, 0],
      [0, 0, 1, 0],
      [0, 0, 0, 1],
    ])
    sync(a)
    expect(Array.from(b.getCrosshairPos())).toEqual(
      Array.from(a.getCrosshairPos()),
    )
  })
})

// The qform from the loaded file still holds the old position, so a moved
// volume is saved with a qform rebuilt at the new one (or none, for a file
// whose pixdim disagrees with its sform).
describe('setVolumeAffine and the qform', () => {
  // qform_code 1: the zero quaternion and offsets agree with the identity sform
  const qformFile = (
    sformCode: number,
    qformCode = 1,
    qoffsetX = 0,
    pixdim = 1,
  ) => {
    const bytes = createNiftiArray(
      [2, 2, 2],
      [pixdim, pixdim, pixdim],
      [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
      2,
      new Uint8Array(8),
    )
    const hdr = new DataView(bytes.buffer)
    hdr.setInt16(252, qformCode, true)
    hdr.setInt16(254, sformCode, true)
    hdr.setFloat32(268, qoffsetX, true)
    return new File([bytes], 'qform.nii')
  }
  const shiftX = [
    [1, 0, 0, 10],
    [0, 1, 0, 0],
    [0, 0, 1, 0],
    [0, 0, 0, 1],
  ]

  const savedCodes = async (nv: NiiVue) => {
    const saved = (await nv.saveVolume()) as Uint8Array
    const hdr = new DataView(saved.buffer, saved.byteOffset)
    return [hdr.getInt16(252, true), hdr.getInt16(254, true)]
  }

  const savedQform = async (nv: NiiVue) => {
    const saved = (await nv.saveVolume()) as Uint8Array
    const hdr = nifti.readHeader(saved.slice().buffer) as nifti.NIFTI1
    return hdr.qform_code > 0 ? hdr.getQformMat() : null
  }

  test('a moved volume is saved with its qform at the new position', async () => {
    const nv = new NiiVue()
    await nv.loadVolumes([{ url: qformFile(1) }])
    // 30 degrees about z with x flipped (qfac -1), then 150 degrees about x
    const c = Math.cos(Math.PI / 6)
    const s = Math.sin(Math.PI / 6)
    const moves = [
      [
        [-c, -s, 0, 10],
        [-s, c, 0, -5],
        [0, 0, 1, 3],
        [0, 0, 0, 1],
      ],
      [
        [1, 0, 0, 0],
        [0, -c, -s, 0],
        [0, s, -c, 7],
        [0, 0, 0, 1],
      ],
    ]
    for (const affine of moves) {
      await nv.setVolumeAffine(0, affine)
      expect((await savedCodes(nv))[0]).toBe(1)
      const qform = await savedQform(nv)
      for (let i = 0; i < 3; i++)
        for (let j = 0; j < 4; j++)
          expect(qform?.[i][j]).toBeCloseTo(affine[i][j], 5)
    }
  })

  test('a sheared volume is saved with a rotation-only qform', async () => {
    const nv = new NiiVue()
    await nv.loadVolumes([{ url: qformFile(1) }])
    await nv.setVolumeAffine(0, [
      [1, 0.6, 0, 0],
      [0, 0.8, 0, 0],
      [0, 0, 1, 0],
      [0, 0, 0, 1],
    ])
    expect(await savedCodes(nv)).toEqual([1, 1])
    const qform = await savedQform(nv)
    // nearest rotation of the column-normalized matrix (numpy SVD: U @ Vt)
    expect(qform?.[0][1]).toBeCloseTo(0.316228, 5)
    expect(qform?.[1][0]).toBeCloseTo(-0.316228, 5)
  })

  test('a rescaled volume is saved with a qform at its new voxel size', async () => {
    const nv = new NiiVue()
    await nv.loadVolumes([{ url: qformFile(1) }])
    const affine = [
      [2, 0, 0, 4],
      [0, 1, 0, 0],
      [0, 0, 1, 0],
      [0, 0, 0, 1],
    ]
    await nv.setVolumeAffine(0, affine)
    expect(await savedCodes(nv)).toEqual([1, 1])
    const saved = (await nv.saveVolume()) as Uint8Array
    const hdr = nifti.readHeader(saved.slice().buffer) as nifti.NIFTI1
    expect(hdr.pixDims.slice(1, 4)).toEqual([2, 1, 1])
    const qform = await savedQform(nv)
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 4; j++)
        expect(qform?.[i][j]).toBeCloseTo(affine[i][j], 5)
  })

  test('a sheared rescale is saved with a rotation-only qform', async () => {
    const nv = new NiiVue()
    await nv.loadVolumes([{ url: qformFile(1) }])
    await nv.setVolumeAffine(0, [
      [2, 0.3, 0, 0],
      [0, 1, 0, 0],
      [0, 0, 1, 0],
      [0, 0, 0, 1],
    ])
    expect(await savedCodes(nv)).toEqual([1, 1])
  })

  test('a moved volume whose pixdim disagrees with its sform drops the qform', async () => {
    const nv = new NiiVue()
    await nv.loadVolumes([{ url: qformFile(1, 1, 0, 0.5) }])
    await nv.setVolumeAffine(0, shiftX)
    expect(await savedCodes(nv)).toEqual([0, 1])
  })

  test('resetting a moved volume restores its loaded qform', async () => {
    const nv = new NiiVue()
    // SPM style: scanner qform 5 mm from the aligned sform
    await nv.loadVolumes([{ url: qformFile(2, 1, 5) }])
    await nv.setVolumeAffine(0, shiftX)
    await nv.resetVolumeAffine(0)
    expect(await savedCodes(nv)).toEqual([1, 2])
    expect(nv.volumes[0].hdr.qoffset_x).toBe(5)
  })

  test('setting the affine a volume already has keeps its codes', async () => {
    const nv = new NiiVue()
    await nv.loadVolumes([{ url: qformFile(1) }])
    await nv.setVolumeAffine(0, nv.getVolumeAffine(0))
    expect(await savedCodes(nv)).toEqual([1, 1])
  })

  test('a volume of unknown orientation is saved without a transform', async () => {
    // Stored top row first, as pictures are, in two frames.
    const raw = niftiBytes({
      dims: [2, 2, 1, 2],
      datatype: 'uint8',
      voxel: (i) => i,
    })
    new DataView(raw.buffer).setFloat32(300, -1, true) // srow_y[1]
    const nv = new NiiVue()
    await nv.loadVolumes([
      { url: new File([raw], 'a.nii'), isOrientationUnknown: true },
    ])
    expect(await savedCodes(nv)).toEqual([0, 0])
    // Readers ignore the affine, so the voxels are in the displayed order.
    const saved = (await nv.saveVolume()) as Uint8Array
    expect([...saved.slice(352)]).toEqual([2, 3, 0, 1, 6, 7, 4, 5])

    // Without codes a negative pixdim is what flips; a saved copy must not.
    new DataView(raw.buffer).setInt16(254, 0, true) // sform_code
    new DataView(raw.buffer).setFloat32(84, -1, true) // pixdim[2]
    await nv.loadVolumes([{ url: new File([raw], 'b.nii') }])
    const flipped = (await nv.saveVolume()) as Uint8Array<ArrayBuffer>
    await nv.loadVolumes([{ url: new File([flipped], 'c.nii') }])
    expect(await nv.saveVolume()).toEqual(flipped)
  })

  test('loading deferred 4D frames keeps a moved qform', async () => {
    const raw = niftiBytes({
      dims: [2, 2, 2, 4],
      datatype: 'uint8',
      voxel: (i) => i,
    })
    new DataView(raw.buffer).setInt16(252, 1, true) // qform_code
    const nv = new NiiVue()
    const url = new File([raw], 'bold.nii')
    await nv.loadVolumes([{ url, limitFrames4D: 2 }])
    await nv.setVolumeAffine(0, shiftX)
    // Until then a save holds, and states, two frames.
    const partial = (await nv.saveVolume()) as Uint8Array
    const { dims } = nifti.readHeader(partial.slice().buffer) as nifti.NIFTI1
    expect([dims[0], dims[4], partial.length]).toEqual([4, 2, 352 + 16])
    await nv.loadDeferred4DVolumes(nv.volumes[0].id)
    expect(nv.volumes[0].nFrame4D).toBe(4)
    expect((await savedQform(nv))?.[0][3]).toBe(10)
  })

  test('a moved qform-only volume keeps its space code', async () => {
    const nv = new NiiVue()
    await nv.loadVolumes([{ url: qformFile(0, 4) }]) // qform_code 4: MNI
    await nv.setVolumeAffine(0, shiftX)
    expect(await savedCodes(nv)).toEqual([4, 4])
  })
})

test('an old document carrying interaction.isDragDropEnabled leaves the controller value', async () => {
  const nv = new NiiVue()
  const doc = NVDocument.deserialize(nv.serializeDocument())
  const old = {
    ...doc,
    interaction: { ...doc.interaction, isDragDropEnabled: false },
  }
  await nv.loadDocument(documentFile(JSON.stringify(old), 'old.nvd'))
  expect(nv.isDragDropEnabled).toBe(true)
  expect(nv.model.interaction).not.toHaveProperty('isDragDropEnabled')
})

describe('a volume move keeps its voxel sizes in step', () => {
  // 4x4x1 axial grid; pixdim 0.5 disagrees with the 1 mm sform on purpose.
  const load = async (pixDims: number[]) => {
    const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
    const nii = createNiftiArray(
      [4, 4, 1],
      pixDims,
      identity,
      2,
      new Uint8Array(16),
    )
    const nv = new NiiVue()
    await nv.loadVolumes([{ url: new File([nii], 'grid.nii') }])
    return { nv, vol: nv.volumes[0] }
  }
  const area = (vol: NVImage) =>
    computeAnnotationStats(
      makeAnnotation({
        polygons: [{ outer: rectRing(-100, -100, 200), holes: [] }],
        shape: { type: 'freehand', start: { x: 0, y: 0 }, end: { x: 0, y: 0 } },
      }),
      vol,
    )?.area

  test('a rescale updates pixdim, its RAS copy and area; reset restores them', async () => {
    const { nv, vol } = await load([1, 1, 1])
    expect(area(vol)).toBe(16)
    await nv.applyVolumeTransform(0, {
      translation: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [2, 1, 1],
    })
    expect(vol.hdr.pixDims.slice(1, 4)).toEqual([2, 1, 1])
    expect(vol.pixDimsRAS?.slice(1, 4)).toEqual([2, 1, 1])
    expect(area(vol)).toBe(32)
    await nv.resetVolumeAffine(0)
    expect(vol.hdr.pixDims.slice(1, 4)).toEqual([1, 1, 1])
    expect(area(vol)).toBe(16)
  })

  test('small scale steps add up to a pixdim change', async () => {
    const { nv, vol } = await load([1, 1, 1])
    for (let i = 0; i < 20; i++)
      await nv.applyVolumeTransform(0, {
        translation: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1.00002, 1, 1],
      })
    expect(vol.hdr.pixDims[1]).toBeCloseTo(1.00002 ** 20, 5)
  })

  test('a rigid move keeps a disagreeing pixdim bit-identical, reset restores it', async () => {
    const { nv, vol } = await load([0.5, 0.5, 0.5])
    const before = [...vol.hdr.pixDims]
    await nv.applyVolumeTransform(0, {
      translation: [3, -2, 7],
      rotation: [30, 20, 10],
      scale: [1, 1, 1],
    })
    expect(vol.hdr.pixDims).toEqual(before)
    await nv.applyVolumeTransform(0, {
      translation: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [3, 1, 1],
    })
    await nv.resetVolumeAffine(0)
    expect(vol.hdr.pixDims).toEqual(before)
  })
})
