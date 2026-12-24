import { afterEach, expect, test } from 'bun:test'
import NiiVue, { tileVisibleWindowMM } from '@niivue/niivue'
import {
  getNiivueEntry,
  type NiivueViewportEntry,
  registerNiivue,
  unregisterNiivue,
  updateNiivueViewport,
} from './niivueRegistry'
import { nifti1 } from './testNifti'
import {
  joinSyncGroups,
  placeCrosshairOnLoad,
  toggleSliceSync,
} from './viewportSync'

// Panes stay registered otherwise and break suites that need an empty registry.
const panes: string[] = []
afterEach(() => {
  for (const id of panes.splice(0)) unregisterNiivue(id)
})

// A pane showing display sets `uids` (base first, then overlays), recording
// its broadcast targets and the windows set on it.
const pane = (id: string, uids: string[], tile?: object) => {
  const volumes = uids.map((uid) => ({ hdr: { uid }, calMin: 0, calMax: 1 }))
  const listeners: Record<string, ((e: Event) => void)[]> = {}
  const emit = (type: string, detail: unknown) => {
    for (const f of listeners[type] ?? []) f(new CustomEvent(type, { detail }))
  }
  let pan: Float32Array = new Float32Array([0, 0, 0, 1])
  const p = {
    emit,
    targets: [] as unknown[],
    volumes,
    view: tile && { screenSlices: [tile] },
    get pan2Dxyzmm() {
      return pan
    },
    set pan2Dxyzmm(v: Float32Array) {
      pan = v
      emit('change', { property: 'pan2Dxyzmm', value: v })
    },
    broadcastTo: (t?: unknown[]) => {
      p.targets = t ?? []
    },
    addEventListener: (type: string, f: (e: Event) => void) => {
      listeners[type] = [...(listeners[type] ?? []), f]
    },
    removeEventListener: () => {},
    setVolume: async (i: number, w: { calMin: number; calMax: number }) => {
      Object.assign(volumes[i] as object, w)
      emit('volumeUpdated', { volumeIndex: i, volume: volumes[i], changes: w })
    },
  }
  const nv = p as typeof p & NiiVue
  registerNiivue(id, nv)
  panes.push(id)
  const entry = getNiivueEntry(id) as NiivueViewportEntry
  entry.displaySets = [{ displaySetInstanceUID: uids[0] }]
  for (const v of volumes.slice(1))
    entry.overlays.set(v.hdr.uid, v.hdr as never)
  return nv
}

test('panes sharing a camera or VOI group share the crosshair; others stay out', () => {
  const [ax, cor, vr] = [
    pane('ax', ['ct']),
    pane('cor', ['ct']),
    pane('vr', ['ct']),
  ]
  const leaveAx = joinSyncGroups('ax', ax, [{ type: 'voi', id: 'mpr' }])
  joinSyncGroups('cor', cor, [
    { type: 'voi', id: 'mpr' },
    { type: 'hydrateseg', id: 'for' },
  ])
  joinSyncGroups('vr', vr, [{ type: 'cameraPosition', id: 'other' }])
  expect(ax.targets).toEqual([cor])
  expect(cor.targets).toEqual([ax])
  expect(vr.targets).toEqual([])
  leaveAx()
  expect(cor.targets).toEqual([])
})

test('a pane emptied of its volumes stops broadcasting', () => {
  const [ax, cor] = [pane('ax', ['ct']), pane('cor', ['ct'])]
  joinSyncGroups('ax', ax, [{ type: 'voi', id: 'mpr' }])
  joinSyncGroups('cor', cor, [{ type: 'voi', id: 'mpr' }])
  expect(ax.targets).toEqual([cor])
  // As removeAllVolumes: the event follows the removal.
  const [removed] = ax.volumes.splice(0)
  ax.emit('volumeRemoved', { volume: removed, index: 0 })
  expect(ax.targets).toEqual([])
  expect(cor.targets).toEqual([ax])
})

test('Image Slice Sync links reconstructable panes without a shared group', () => {
  const [a, b, scout] = [
    pane('s1', ['ct']),
    pane('s2', ['ct2']),
    pane('s3', ['sc']),
  ]
  ;(getNiivueEntry('s3') as NiivueViewportEntry).displaySets = [
    { displaySetInstanceUID: 'sc', isReconstructable: false },
  ]
  const leave = [
    joinSyncGroups('s1', a, undefined),
    joinSyncGroups('s2', b, undefined),
    joinSyncGroups('s3', scout, undefined),
  ]
  expect(a.targets).toEqual([])
  expect(toggleSliceSync()).toBe(true)
  expect(a.targets).toEqual([b])
  expect(scout.targets).toEqual([])
  expect(toggleSliceSync()).toBe(false)
  expect(a.targets).toEqual([])
  for (const l of leave) l()
})

// OHIF puts hydrateseg on every pane, across frames of reference.
test('a shared hydrateseg group alone links no crosshair', () => {
  const [a, b] = [pane('a', ['ct']), pane('b', ['mr'])]
  joinSyncGroups('a', a, [{ type: 'hydrateseg', id: 'sameFORId' }])
  joinSyncGroups('b', b, [{ type: 'hydrateseg', id: 'sameFORId' }])
  expect(a.targets).toEqual([])
  expect(b.targets).toEqual([])
})

test('a VOI group windows the same display set, source to target only', async () => {
  // TMTV: PT windows the fusion's PT overlay (not its CT base); fusion is not a source.
  const pt = pane('pt', ['PT'])
  const fusion = pane('fusion', ['CT', 'PT'])
  const ct = pane('ct', ['CT'])
  joinSyncGroups('pt', pt, [{ type: 'voi', id: 'ptFusion', target: false }])
  joinSyncGroups('fusion', fusion, [
    { type: 'voi', id: 'ptFusion', source: false },
    { type: 'voi', id: 'ctWL', source: false },
  ])
  joinSyncGroups('ct', ct, [{ type: 'voi', id: 'ctWL' }])
  await pt.setVolume(0, { calMin: 0, calMax: 5 })
  expect(fusion.volumes[1]).toMatchObject({ calMin: 0, calMax: 5 })
  expect(fusion.volumes[0]).toMatchObject({ calMin: 0, calMax: 1 })
  await ct.setVolume(0, { calMin: -160, calMax: 240 })
  expect(fusion.volumes[0]).toMatchObject({ calMin: -160, calMax: 240 })
  await fusion.setVolume(1, { calMin: 1, calMax: 2 })
  expect(pt.volumes[0]).toMatchObject({ calMin: 0, calMax: 5 })
})

test('a camera group does not move a pane in a same-id VOI group', () => {
  const tile = {
    axCorSag: 0,
    leftTopWidthHeight: [0, 0, 100, 100],
    screen: { mnMM: [-10, -10], mxMM: [10, 10] },
  }
  const src = pane('src', ['CT'], tile)
  const dst = pane('dst', ['CT'], tile)
  joinSyncGroups('src', src, [{ type: 'cameraPosition', id: 'shared' }])
  joinSyncGroups('dst', dst, [{ type: 'voi', id: 'shared' }])
  src.pan2Dxyzmm = new Float32Array([5, 6, 7, 2])
  expect([...dst.pan2Dxyzmm]).toEqual([0, 0, 0, 1])
})

test('preclinical-4d groups: camera per orientation, VOI per ct/pt/fusion', async () => {
  const cam = (id: string) => ({ type: 'cameraPosition', id })
  const voi = (id: string, source = true) => ({ type: 'voi', id, source })
  // Axial tiles of D2's unequal fields of view (CT 486 x 0.12471 mm, PET
  // 112 x 0.4 mm, off-centre) on unequal panes, spans pre-zoom as core's.
  const axial = (mn: number[], mx: number[], px: number) => ({
    axCorSag: 0,
    leftTopWidthHeight: [0, 0, px, px],
    screen: { mnMM: mn, mxMM: mx },
  })
  const ctTile = axial([-30.3, -30.3], [30.3, 30.3], 400)
  const ptTile = axial([-20, -25], [24.8, 19.8], 300)
  const ctAx = pane('ctAx', ['CT'], ctTile)
  const ctSag = pane('ctSag', ['CT'])
  const ptAx = pane('ptAx', ['PT'], ptTile)
  const ptSag = pane('ptSag', ['PT'])
  const fuAx = pane('fuAx', ['CT', 'PT'], ctTile)
  joinSyncGroups('ctAx', ctAx, [cam('axial'), voi('ctWL')])
  joinSyncGroups('ctSag', ctSag, [cam('sagittal'), voi('ctWL')])
  joinSyncGroups('ptAx', ptAx, [cam('axial'), voi('ptWL')])
  joinSyncGroups('ptSag', ptSag, [cam('sagittal'), voi('ptWL')])
  joinSyncGroups('fuAx', fuAx, [
    cam('axial'),
    voi('ctWL', false),
    voi('fusionWL'),
    voi('ptFusionWL', false),
  ])
  ctAx.pan2Dxyzmm = new Float32Array([5, 6, 7, 2])
  // Same physical camera: world centre and mm per screen px.
  const view = (tile: typeof ctTile, nv: NiiVue) =>
    (tileVisibleWindowMM(tile as never, nv.pan2Dxyzmm) ?? [])
      .slice(0, 2)
      .flatMap((w) => [
        ((w?.minMM ?? 0) + (w?.maxMM ?? 0)) / 2,
        ((w?.maxMM ?? 0) - (w?.minMM ?? 0)) / (tile.leftTopWidthHeight[2] ?? 1),
      ])
  const ct = view(ctTile, ctAx)
  for (const [tile, nv] of [
    [ptTile, ptAx],
    [ctTile, fuAx],
  ] as const)
    for (const [i, x] of view(tile, nv).entries())
      expect(x).toBeCloseTo(ct[i] ?? Number.NaN, 5)
  expect([...ctSag.pan2Dxyzmm]).toEqual([0, 0, 0, 1])
  await ctAx.setVolume(0, { calMin: -160, calMax: 240 })
  expect(fuAx.volumes[0]).toMatchObject({ calMin: -160, calMax: 240 })
  expect(ptAx.volumes[0]).toMatchObject({ calMin: 0, calMax: 1 })
  // As declared, no pane is a ptFusionWL source: PT reaches PT panes only.
  await ptAx.setVolume(0, { calMin: 0, calMax: 5 })
  expect(ptSag.volumes[0]).toMatchObject({ calMin: 0, calMax: 5 })
  expect(fuAx.volumes[1]).toMatchObject({ calMin: 0, calMax: 1 })
})

test('the first loaded pane in layout order places the crosshair, whichever loads first', async () => {
  let frames: FrameRequestCallback[] = []
  const raf = globalThis.requestAnimationFrame
  globalThis.requestAnimationFrame = (f) => frames.push(f)
  const flush = () => {
    const due = frames
    frames = []
    for (const f of due) f(0)
    return due.length
  }
  const row = [0, 1, 2, 3].map((order) => {
    const nv = new NiiVue({ backend: 'webgl2' })
    const compareDocumentPosition = (other: { order: number }) =>
      other.order > order ? 4 : 2
    nv.canvas = {
      order,
      compareDocumentPosition,
      DOCUMENT_POSITION_FOLLOWING: 4,
    } as never
    registerNiivue(`p${order}`, nv)
    panes.push(`p${order}`)
    // As in tmtv: the first two are linked only through the third.
    // The fourth shares no group.
    const ids = [['first-a'], ['first-b'], ['first-a', 'first-b'], ['first-c']][
      order
    ]
    joinSyncGroups(
      `p${order}`,
      nv,
      ids?.map((id) => ({ type: 'voi', id })),
    )
    return nv
  }) as [NiiVue, NiiVue, NiiVue, NiiVue]
  // Pane i shows 2i + 3 voxels a side, so each has its own centre.
  const load = async (i: 0 | 1 | 2 | 3) => {
    const n = 2 * i + 3
    const id = `p${i}`
    updateNiivueViewport(id, { crosshairPlaced: false })
    const image = nifti1([n, n, n], new Uint8Array(n ** 3), {
      pixdim: [1, 1, 1, 1],
      slope: 1,
      srow: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0],
    })
    await placeCrosshairOnLoad(id, row[i], () =>
      row[i].loadVolumes([{ url: new File([image], 'a.nii') }]),
    )
  }
  const x = (i: 0 | 1 | 2 | 3) =>
    Math.round((row[i].getCrosshairPos()[0] ?? 0) * 100) / 100
  await load(1)
  expect(x(1)).toBe(2) // nothing earlier has loaded: its own centre
  row[1].setCrosshairPos([4, 4, 4])
  await load(2)
  expect(x(2)).toBe(4) // the earlier pane's, though the user moved it
  await load(0)
  expect(x(0)).toBe(1) // first in the layout: its own centre, despite the move
  // Its peers have it before any frame, whose broadcast could be a peer's old one.
  expect([x(1), x(2)]).toEqual([1, 1])
  await load(1)
  expect(x(1)).toBe(1) // the first pane's
  // A pane that has yet to swap in its new series does not count.
  updateNiivueViewport('p0', { crosshairPlaced: false })
  await load(1)
  expect(x(1)).toBe(2)
  // A move reaches panes linked only through others too.
  updateNiivueViewport('p0', { crosshairPlaced: true })
  flush()
  row[0].setCrosshairPos([0, 0, 0])
  flush()
  expect([x(1), x(2)]).toEqual([0, 0])
  flush() // the peers' own frames
  // A linked pane's load does not drop a move still to be sent.
  row[1].setCrosshairPos([1, 1, 1])
  await load(2)
  flush()
  expect([x(0), x(1), x(2)]).toEqual([1, 1, 1])
  // A pane that joins and draws before it has a volume moves no other.
  const late = new NiiVue({ backend: 'webgl2' })
  registerNiivue('late', late)
  panes.push('late')
  joinSyncGroups('late', late, [{ type: 'voi', id: 'first-a' }])
  late.backgroundColor = [0, 0, 0, 1]
  expect(flush()).toBeGreaterThan(0)
  expect(x(0)).toBe(1)
  // Slice sync links a pane both ways though its display set follows its join.
  updateNiivueViewport('p0', { displaySets: [{}] })
  toggleSliceSync()
  updateNiivueViewport('p3', { displaySets: [{}] })
  await load(3)
  flush()
  row[0].setCrosshairPos([2, 2, 2])
  flush()
  toggleSliceSync()
  expect(x(3)).toBe(2)
  globalThis.requestAnimationFrame = raf
})
