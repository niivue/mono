import { expect, test } from 'bun:test'
import NiiVue, { MrsScene } from '@/index'
import { createNiftiArray } from '@/volume/utils'

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

/** A 2x2x1 complex64 grid of 4 points with a NIfTI-MRS (ecode 44) extension. */
function mrsi(): Uint8Array<ArrayBuffer> {
  const nii = createNiftiArray(
    [2, 2, 1],
    [1, 1, 1],
    IDENTITY,
    32,
    new Float32Array(32).fill(1),
  )
  const json = new TextEncoder().encode(
    '{"SpectrometerFrequency":[100],"ResonantNucleus":["1H"]}',
  )
  const esize = Math.ceil((8 + json.length) / 16) * 16
  const out = new Uint8Array(352 + esize + 128)
  out.set(nii.subarray(0, 348))
  out.set(json, 360)
  out.set(nii.subarray(-128), 352 + esize)
  const view = new DataView(out.buffer)
  view.setInt16(40, 4, true) // createNiftiArray writes 3D: add the FID axis
  view.setInt16(48, 4, true)
  view.setFloat32(92, 0.001, true) // dwell time
  view.setFloat32(108, 352 + esize, true) // vox_offset
  out[348] = 1 // has extensions
  view.setInt32(352, esize, true)
  view.setInt32(356, 44, true)
  return out
}

const plain = (name: string) =>
  new File(
    [createNiftiArray([2, 2, 1], [1, 1, 1], IDENTITY, 2, new Uint8Array(4))],
    name,
  )

/** `file`, whose reads run `during` first. */
function whileReading(file: File, during: () => Promise<unknown>): File {
  let ran: Promise<unknown> | undefined
  class Slow extends Blob {
    override async arrayBuffer() {
      ran ??= during()
      await ran
      return super.arrayBuffer()
    }
  }
  file.slice = (start, end) =>
    new Slow([Blob.prototype.slice.call(file, start, end)])
  return file
}

const load = (scene: MrsScene, slow: string, during: () => Promise<unknown>) =>
  scene.load(
    Object.fromEntries(
      [
        ['anatomyUrl', plain('t1.nii')],
        ['mrsiUrl', new File([mrsi()], 'mrsi.nii')],
        ['maskUrl', plain('mask.nii')],
      ].map(([key, file]) => [
        key,
        key === slow ? whileReading(file as File, during) : file,
      ]),
    ) as never,
  )

test('load_bindsTheSpectrumAndMask', async () => {
  const nv = new NiiVue({ backend: 'webgl2' })
  const scene = new MrsScene(nv)
  await load(scene, '', async () => {})
  expect(nv.volumes.map((v) => v.name)).toEqual([
    't1.nii',
    'mrsi.nii',
    'mask.nii',
  ])
  expect(scene.mrs?.id).toBe(nv.volumes[1]?.id)
  expect(nv.signals.length).toBe(1)
  expect(nv.volumes[1]?.modulationImage).toBe(nv.volumes[2]?.id)
})

for (const slow of ['anatomyUrl', 'mrsiUrl', 'maskUrl']) {
  test(`newSceneWhile_${slow}_IsRead_getsNothingFromTheOldLoad`, async () => {
    const nv = new NiiVue({ backend: 'webgl2' })
    const scene = new MrsScene(nv)
    await load(scene, slow, () => nv.loadVolumes([{ url: plain('new.nii') }]))
    expect(nv.volumes.map((v) => v.name)).toEqual(['new.nii'])
    expect(nv.signals.length).toBe(0)
  })

  test(`disposeWhile_${slow}_IsRead_bindsNothing`, async () => {
    const nv = new NiiVue({ backend: 'webgl2' })
    const scene = new MrsScene(nv)
    await load(scene, slow, async () => scene.dispose())
    expect(scene.mrs).toBeNull()
    // Not the viewer's automatic spectrum.
    expect(nv.signals.some((s) => s.name === 'MRSI spectrum')).toBe(false)
    const read = ['anatomyUrl', 'mrsiUrl', 'maskUrl'].indexOf(slow)
    // The anatomy is the viewer's own load; nothing read later is added.
    expect(nv.volumes.length).toBe(Math.max(1, read))
  })
}

test('loadWithoutAnatomyWhileAnOlderAnatomyIsRead_keepsItsOwnMrsi', async () => {
  const nv = new NiiVue({ backend: 'webgl2' })
  const scene = new MrsScene(nv)
  let newer: Promise<void> | undefined
  await load(scene, 'anatomyUrl', async () => {
    newer = scene.load({ mrsiUrl: new File([mrsi()], 'b.nii') })
  })
  await newer
  expect(nv.volumes.map((v) => v.name)).toEqual(['t1.nii', 'b.nii'])
  expect(scene.mrs?.id).toBe(nv.volumes[1]?.id)
})

test('loadWithoutAnatomy_doesNotWaitForAnAnatomyThatCannotLand', async () => {
  const nv = new NiiVue({ backend: 'webgl2' })
  const scene = new MrsScene(nv)
  void load(scene, 'anatomyUrl', () => new Promise(() => {}))
  await nv.loadVolumes([{ url: plain('new.nii') }])
  await scene.load({ mrsiUrl: new File([mrsi()], 'b.nii') })
  expect(scene.mrs?.id).toBe(nv.volumes[1]?.id)
}, 1000)

test('disposeFromSignalLoaded_removesOnlyItsSpectrum', async () => {
  const nv = new NiiVue({ backend: 'webgl2' })
  const scene = new MrsScene(nv)
  nv.addEventListener('signalLoaded', (e) => {
    if (e.detail.signal.name !== 'MRSI spectrum') return
    nv.addMrsiSignal(nv.volumes[1]?.id ?? '', { name: 'comparison' })
    scene.dispose()
  })
  await load(scene, '', async () => {})
  expect(nv.signals.map((s) => s.name)).toEqual(['comparison'])
})

test('aSpectrumAddedFromSignalLoaded_isLeftAlone', async () => {
  const nv = new NiiVue({ backend: 'webgl2' })
  const scene = new MrsScene(nv)
  nv.addEventListener('signalLoaded', (e) => {
    if (e.detail.signal.name === 'MRSI spectrum')
      nv.addMrsiSignal(nv.volumes[1]?.id ?? '', { name: 'comparison' })
  })
  await load(scene, '', async () => {})
  scene.setComponent('imag')
  expect(nv.signals[1]?.name).toBe('comparison')
  expect(nv.signals[1]?.display.mode).not.toBe('imag')
  scene.dispose()
  expect(nv.signals.map((s) => s.name)).toEqual(['comparison'])
})

test('disposeOnceAMapIsAdded_stillStylesIt', async () => {
  const nv = new NiiVue({ backend: 'webgl2' })
  const scene = new MrsScene(nv)
  await load(scene, '', async () => {})
  nv.addEventListener('volumeLoaded', () => scene.dispose(), { once: true })
  await scene.makeMap([1, 2])
  expect(nv.volumes[3]?.colormap).toBe('redyell')
})

test('disposedWhileAReadFails_resolves', async () => {
  const scene = new MrsScene(new NiiVue({ backend: 'webgl2' }))
  const broken = new File([new Uint8Array(400)], 'broken.nii')
  await scene.load({
    mrsiUrl: whileReading(broken, async () => scene.dispose()),
  })
})

test('newMrsiReusingTheIdWhileTheMaskIsRead_isLeftAlone', async () => {
  const nv = new NiiVue({ backend: 'webgl2' })
  const scene = new MrsScene(nv)
  await load(scene, 'maskUrl', async () => {
    await nv.loadVolumes([{ url: new File([mrsi()], 'mrsi.nii') }])
    nv.addMrsiSignal(nv.volumes[0]?.id ?? '')
  })
  expect(scene.mrs).toBeNull()
  scene.dispose()
  expect(nv.signals.length).toBe(1)
})

test('newSceneReusingAMapsId_isLeftUnmasked', async () => {
  const nv = new NiiVue({ backend: 'webgl2' })
  const scene = new MrsScene(nv)
  await load(scene, '', async () => {})
  const other = await nv.prepareVolume({ url: plain('other.nii') })
  other.id = 'same'
  let replaced: Promise<unknown> | undefined
  nv.addEventListener(
    'volumeLoaded',
    () => {
      replaced = nv.loadVolumes([other])
    },
    { once: true },
  )
  await scene.makeMap([1, 2], { name: 'same' })
  await replaced
  expect(nv.volumes.map((v) => [v.id, v.modulationImage])).toEqual([
    ['same', undefined],
  ])
})

test('disposeRightAfterMakeMap_addsNoMap', async () => {
  const nv = new NiiVue({ backend: 'webgl2' })
  const scene = new MrsScene(nv)
  await load(scene, '', async () => {})
  const map = scene.makeMap([1, 2])
  scene.dispose()
  await map
  expect(nv.volumes.length).toBe(3)
})

test('viewerClearedWhileTheMaskIsRead_staysEmpty', async () => {
  const nv = new NiiVue({ backend: 'webgl2' })
  await load(new MrsScene(nv), 'maskUrl', () => nv.removeAllVolumes())
  expect(nv.volumes.length).toBe(0)
})

test('twoMapsOfOneBandAtOnce_areBothStyled', async () => {
  const nv = new NiiVue({ backend: 'webgl2' })
  const scene = new MrsScene(nv)
  await load(scene, '', async () => {})
  await Promise.all([scene.makeMap([1, 2]), scene.makeMap([1, 2])])
  expect(nv.volumes.slice(3).map((v) => v.colormap)).toEqual([
    'redyell',
    'redyell',
  ])
})
