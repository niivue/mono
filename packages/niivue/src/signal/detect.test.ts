import { describe, expect, test } from 'bun:test'
import { readDevImageBuffer as ab } from '@/testing/headless'
import { niftiBufferIsSignal } from './detect'

describe('niftiBufferIsSignal', () => {
  test('nonSpatialFileIsSignal', () => {
    // 1x1x1x1024x64 complex SVS: routed to signal by lack of spatial extent
    expect(niftiBufferIsSignal(ab('signals/svs_se_30.nii.gz'))).toBe(true)
  })

  test('spatialVolumeIsNotSignal', () => {
    // A spatial volume stays a volume even if it (hypothetically) carried MRS
    // fields — spatial spectroscopy (MRSI) is not routed to the signal path.
    expect(niftiBufferIsSignal(ab('volumes/RAS.nii.gz'))).toBe(false)
  })

  test('garbageIsNotSignal', () => {
    const garbage = new Uint8Array([1, 2, 3, 4]).buffer
    expect(niftiBufferIsSignal(garbage)).toBe(false)
  })
})
