import { describe, expect, test } from 'bun:test'
import { readDevImageBuffer as ab } from '@/testing/headless'
import { niftiIsSignal } from './detect'

describe('niftiIsSignal', () => {
  test('nonSpatialFileIsSignal', async () => {
    // 1x1x1x1024x64 complex SVS: routed to signal by lack of spatial extent
    expect(
      await niftiIsSignal(new Blob([ab('signals/svs_se_30.nii.gz')])),
    ).toBe(true)
  })

  test('spatialVolumeIsNotSignal', async () => {
    // A spatial volume stays a volume even if it (hypothetically) carried MRS
    // fields — spatial spectroscopy (MRSI) is not routed to the signal path.
    expect(await niftiIsSignal(new Blob([ab('volumes/RAS.nii.gz')]))).toBe(
      false,
    )
  })

  test('garbageIsNotSignal', async () => {
    const garbage = new Uint8Array([1, 2, 3, 4]).buffer
    expect(await niftiIsSignal(new Blob([garbage]))).toBe(false)
  })
})
