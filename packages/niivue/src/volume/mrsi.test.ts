import { describe, expect, test } from 'bun:test'
import { NiiDataType } from '@/NVConstants'
import type { NIFTI1, NVImage } from '@/NVTypes'
import { isMrsiVolume, prepareMrsiVolume } from './mrsi'
import { extractVoxelFid } from './utils'

// A NIfTI-MRS ecode-44 header extension carrying SpectrometerFrequency +
// ResonantNucleus (the metadata that gates MRSI detection).
function mrsExtension(): { ecode: number; edata: ArrayBuffer } {
  const json = JSON.stringify({
    SpectrometerFrequency: [100],
    ResonantNucleus: ['1H'],
  })
  const bytes = new TextEncoder().encode(json)
  return { ecode: 44, edata: bytes.buffer as ArrayBuffer }
}

// Minimal NIfTI-1-shaped header for a 2x2x1 grid with 4 spectral points,
// complex64. Only the fields prepareMrsiVolume reads are populated. By default
// it carries a NIfTI-MRS ecode-44 extension so it is detected as MRSI.
function complexHeader(): NIFTI1 {
  const dims = [4, 2, 2, 1, 4, 1, 1, 1]
  const pixDims = [1, 2, 2, 2, 0.001, 0, 0, 0]
  // identity-ish affine (2 mm voxels)
  const affine = [
    [2, 0, 0, 0],
    [0, 2, 0, 0],
    [0, 0, 2, 0],
    [0, 0, 0, 1],
  ]
  return {
    dims,
    pixDims,
    affine,
    datatypeCode: NiiDataType.DT_COMPLEX64,
    numBitsPerVoxel: 64,
    scl_slope: 1,
    scl_inter: 0,
    extensions: [mrsExtension()],
  } as unknown as NIFTI1
}

describe('isMrsiVolume', () => {
  test('trueForSpatialComplex4DWithMrsMetadata', () => {
    expect(isMrsiVolume(complexHeader())).toBe(true)
  })

  test('falseForComplex4DWithoutMrsMetadata', () => {
    // A spatial complex 4D NIfTI with NO MRS header extension (e.g. complex
    // fMRI) must NOT be rewritten into a scalar MRSI map.
    const h = complexHeader()
    ;(h as unknown as { extensions: unknown[] }).extensions = []
    expect(isMrsiVolume(h)).toBe(false)
  })

  test('falseForNonSpatialComplex', () => {
    const h = complexHeader()
    h.dims = [4, 1, 1, 1, 4, 1, 1, 1]
    expect(isMrsiVolume(h)).toBe(false)
  })

  test('falseForRealVolume', () => {
    const h = complexHeader()
    h.datatypeCode = NiiDataType.DT_FLOAT32
    expect(isMrsiVolume(h)).toBe(false)
  })
})

describe('prepareMrsiVolume', () => {
  test('derivesScalarMapAndRetainsFID', () => {
    const nVox3D = 4
    const nPoints = 4
    // interleaved re/im in native frame-major order: complex(v,p) at 2*(v + p*nVox3D)
    const fid = new Float32Array(nVox3D * nPoints * 2)
    for (let v = 0; v < nVox3D; v++) {
      for (let p = 0; p < nPoints; p++) {
        const ci = 2 * (v + p * nVox3D)
        fid[ci] = v + 1 // re
        fid[ci + 1] = p // im
      }
    }
    // Strip the MRS extension so spectrometerFreq is null and the map uses the
    // first-point-magnitude fallback (deterministic, no FFT) for this assertion.
    const hdr = complexHeader()
    ;(hdr as unknown as { extensions: unknown[] }).extensions = []
    const prepped = prepareMrsiVolume(hdr, fid.buffer)
    // scalar map: one value per spatial voxel
    expect(prepped.img.length).toBe(nVox3D)
    // no spectrometer freq -> first-point magnitude = hypot(re@p0, im@p0=0) = v+1
    for (let v = 0; v < nVox3D; v++) {
      expect(prepped.img[v]).toBeCloseTo(v + 1, 5)
    }
    // header is now real float32, single 3D frame
    expect(prepped.hdr.datatypeCode).toBe(NiiDataType.DT_FLOAT32)
    expect(prepped.hdr.dims[4]).toBe(1)
    // retained metadata
    expect(prepped.mrsMeta.nPoints).toBe(nPoints)
    expect(prepped.mrsMeta.nTransients).toBe(1)
    expect(prepped.mrsMeta.dwell).toBeCloseTo(0.001, 6)
    expect(prepped.complexFID.length).toBe(fid.length)
  })
})

describe('extractVoxelFid', () => {
  test('pullsNativeFrameMajorSamples', () => {
    const nVox3D = 4
    const nPoints = 4
    const fid = new Float32Array(nVox3D * nPoints * 2)
    for (let v = 0; v < nVox3D; v++) {
      for (let p = 0; p < nPoints; p++) {
        const ci = 2 * (v + p * nVox3D)
        fid[ci] = 10 * v + p // re encodes (voxel, point)
        fid[ci + 1] = -p
      }
    }
    // Identity RAS mapping for a 2x2x1 grid.
    const vol = {
      complexFID: fid,
      mrsMeta: {
        spectrometerFreq: null,
        nucleus: '1H',
        dwell: 0.001,
        nPoints,
        nTransients: 1,
      },
      nVox3D,
      dimsRAS: [3, 2, 2, 1],
      img2RASstart: [0, 0, 0],
      img2RASstep: [1, 2, 4],
    } as unknown as NVImage

    // voxel (1,0,0) -> native index 1
    const out = extractVoxelFid(vol, 1, 0, 0)
    expect(out).not.toBeNull()
    const fidOut = out as Float32Array
    expect(fidOut.length).toBe(nPoints * 2)
    for (let p = 0; p < nPoints; p++) {
      expect(fidOut[2 * p]).toBeCloseTo(10 * 1 + p, 5)
      expect(fidOut[2 * p + 1]).toBeCloseTo(-p, 5)
    }

    // out of bounds -> null
    expect(extractVoxelFid(vol, 5, 0, 0)).toBeNull()
  })
})

describe('plain NIfTI-MRS load (#992)', () => {
  test('attachesOneLiveSpectrumAndRetiresItWithItsVolume', async () => {
    const { default: NiiVue } = await import('@/index')
    const { devImageUrl } = await import('@/testing/headless')
    const url = devImageUrl('signals/mrsi.nii.gz')
    const nv = new NiiVue({ backend: 'webgl2' })
    await nv.loadVolumes([{ url }])
    const [sig] = nv.signals
    expect(nv.signals.length).toBe(1)
    expect(sig.followsCrosshair).toBe(true)
    expect(sig.attachedToId).toBe(nv.volumes[0].id)
    expect(nv.isGraphVisible).toBe(true)
    expect(nv.model.collectGraphData()?.series?.[0].y.length).toBe(1024)
    // An explicit spectrum (as MrsScene adds) replaces the automatic one.
    nv.addMrsiSignal(nv.volumes[0].id as string, { name: 'mine' })
    expect(nv.signals.map((s) => s.name)).toEqual(['mine'])
    // The swap keeps the graph the automatic one showed.
    expect(nv.model.collectGraphData()?.series?.[0]?.y.length).toBe(1024)
    // Replacing the volume retires an automatic spectrum and the graph it showed.
    await nv.loadVolumes([{ url }])
    await nv.loadVolumes([{ url: devImageUrl('volumes/hippo.nii.gz') }])
    expect(nv.signals.length).toBe(1) // the explicit one stays
    const plain = new NiiVue({ backend: 'webgl2' })
    const changes: unknown[] = []
    plain.addEventListener('change', (e) => changes.push(e.detail.property))
    await plain.loadVolumes([{ url }])
    await plain.loadVolumes([{ url: devImageUrl('volumes/hippo.nii.gz') }])
    expect([plain.signals.length, plain.isGraphVisible]).toEqual([0, false])
    // Hosts hear the graph turn on and off.
    expect(changes.filter((p) => p === 'isGraphVisible')).toHaveLength(2)
    // Another signal keeps the graph it shares.
    await plain.loadVolumes([{ url }])
    await plain.loadSignals([{ url: devImageUrl('signals/svs_se_30.nii.gz') }])
    await plain.removeVolume(0)
    expect([plain.signals.length, plain.isGraphVisible]).toEqual([1, true])
    // ...until the last signal goes.
    plain.removeAllSignals()
    expect(plain.isGraphVisible).toBe(false)
    // Only a newly loaded MRSI volume gets one: an unrelated add never does.
    await plain.loadSignals([{ url: devImageUrl('signals/svs_se_30.nii.gz') }])
    await plain.addVolume({ url })
    plain.removeAllSignals()
    await plain.addVolume({ url: devImageUrl('volumes/hippo.nii.gz') })
    expect([plain.signals.length, plain.isGraphVisible]).toEqual([0, false])
    // Owned before listeners run: a host signal added from signalLoaded survives.
    const host = new NiiVue({ backend: 'webgl2' })
    await plain.loadSignals([{ url: devImageUrl('signals/svs_se_30.nii.gz') }])
    const svs = plain.signals[0]
    // An already-loaded signal is added synchronously, inside the event.
    host.addEventListener('signalLoaded', () => void host.addSignal(svs), {
      once: true,
    })
    await host.loadVolumes([{ url }])
    // Listeners that remove the volume or attach their own spectrum leave one.
    const cb = new NiiVue({ backend: 'webgl2' })
    cb.addEventListener('volumeLoaded', () => void cb.removeVolume(0), {
      once: true,
    })
    await cb.addVolume({ url })
    expect([cb.volumes.length, cb.signals.length]).toEqual([0, 0])
    cb.addEventListener('change', (e) => {
      if (e.detail.property === 'isGraphVisible' && e.detail.value)
        cb.addMrsiSignal(cb.volumes[0].id as string, { name: 'mine' })
    })
    await cb.addVolume({ url })
    expect(cb.signals.map((s) => s.name)).toEqual(['mine'])
    // signalLoaded listeners: a swapped-in spectrum still gets the graph...
    const sl = new NiiVue({ backend: 'webgl2' })
    sl.addEventListener(
      'signalLoaded',
      () => sl.addMrsiSignal(sl.volumes[0].id as string, { name: 'mine' }),
      { once: true },
    )
    await sl.loadVolumes([{ url }])
    expect([sl.signals.length, sl.isGraphVisible]).toEqual([1, true])
    // ...and a removed one leaves it off.
    const sr = new NiiVue({ backend: 'webgl2' })
    sr.addEventListener('signalLoaded', () => void sr.removeSignal(0), {
      once: true,
    })
    await sr.loadVolumes([{ url }])
    expect([sr.signals.length, sr.isGraphVisible]).toEqual([0, false])
    await host.loadVolumes([{ url: devImageUrl('volumes/hippo.nii.gz') }])
    expect(host.signals.map((s) => s.followsCrosshair ?? false)).toEqual([
      false,
    ])
    // A host's explicit false keeps the graph hidden.
    const hidden = new NiiVue({ backend: 'webgl2', isGraphVisible: false })
    await hidden.loadVolumes([{ url }])
    expect([hidden.signals.length, hidden.isGraphVisible]).toEqual([1, false])
  })
})
