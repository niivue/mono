import { expect, spyOn, test } from 'bun:test'
import NiiVue from '@/index'
import {
  niftiBytes,
  readDevImageBuffer,
  serveDevImages,
} from '@/testing/headless'
import { loadVolume, VolumeTooLargeError, volumeFormat } from './NVVolume'
import * as afni from './readers/afni'
import * as mgh from './readers/mgh'
import * as nii from './readers/nii'

// `limitFrames4D` must bound DECODING, not only retention (see
// notes/agents/formats-and-volumes.md, "Both load paths must FORWARD the limit"). The gzip stream is truncated
// after frame 0: a bounded read succeeds, a full decode cannot reach the end
// of the member, so the outcome says how much was decoded. Under Bun the load
// takes the main-thread path (loadBridge's fallback); the worker path is
// pinned by e2e/partial-decode-4d.spec.ts.

const [NX, NY, NZ, FRAMES] = [16, 16, 8, 400]
const FRAME = NX * NY * NZ

async function truncated4D(): Promise<File> {
  // Frame 0 carries a marker so we can prove which frame survived.
  const raw = niftiBytes({
    dims: [NX, NY, NZ, FRAMES],
    datatype: 'uint16',
    pixDims: [2, 2, 2],
    voxel: (i) => (i < FRAME ? 1234 : 0),
  })
  const gz = new Uint8Array(
    await new Response(
      new Blob([raw]).stream().pipeThrough(new CompressionStream('gzip')),
    ).arrayBuffer(),
  )
  // Keep the header and frame 0, then cut mid-member.
  return new File([gz.slice(0, Math.floor(gz.length * 0.6))], 'trunc4d.nii.gz')
}

test('a 4D request decodes only the frames it asked for', async () => {
  const file = await truncated4D()
  const nv = new NiiVue({ backend: 'webgl2' })

  // Control: without a limit these bytes cannot be decoded at all. If this
  // ever stops throwing, the truncation is not biting and the assertions
  // below would be vacuous.
  let unboundedThrew = false
  try {
    await nv.loadVolumes([{ url: file, name: 'trunc4d.nii.gz' }])
  } catch {
    unboundedThrew = true
  }
  expect(unboundedThrew).toBe(true)

  await nv.loadVolumes([
    { url: file, name: 'trunc4d.nii.gz', limitFrames4D: 1 },
  ])
  const vol = nv.volumes[0]
  expect(vol.img?.length).toBe(FRAME)
  expect(vol.img?.[0]).toBe(1234)
  // The header still describes the whole series; only the read was bounded.
  expect(vol.nTotalFrame4D).toBe(FRAMES)
  expect(vol.nFrame4D).toBe(1)
})

test('a remote .nii preview stops a single GET across split headers and frames', async () => {
  const raw = niftiBytes({
    dims: [4, 4, 4, 10],
    datatype: 'uint16',
    voxel: (i) => i,
  })
  // Put the voxels beyond the first header read.
  const bytes = new Uint8Array(raw.length + 32)
  bytes.set(raw.subarray(0, 352))
  new DataView(bytes.buffer).setFloat32(108, 384, true)
  bytes.set(raw.subarray(352), 384)
  let cancelled = false
  const body = new ReadableStream<Uint8Array>(
    {
      start(c) {
        for (const [start, end] of [
          [0, 100],
          [100, 360],
          [360, 410],
          [410, 1050],
        ]) {
          c.enqueue(bytes.subarray(start, end))
        }
      },
      pull(c) {
        c.error(new Error('read past the preview'))
      },
      cancel() {
        cancelled = true
      },
    },
    { highWaterMark: 0 },
  )
  const fetchMock = spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(new Response(body))
    .mockResolvedValueOnce(new Response(bytes))
  const nv = new NiiVue()
  try {
    await nv.loadVolumes([
      { url: '/objects/abc?filename=bold.nii', limitFrames4D: 5 },
    ])
    const vol = nv.volumes[0]
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(cancelled).toBe(true)
    expect([vol.nFrame4D, vol.nTotalFrame4D]).toEqual([5, 10])
    expect(vol.img?.length).toBe(320)
    expect(vol.img?.[319]).toBe(319)
    await nv.loadDeferred4DVolumes(vol.id as string)
    expect(vol.nFrame4D).toBe(10)
    expect(vol.img?.[639]).toBe(639)
  } finally {
    fetchMock.mockRestore()
    nv.destroy()
  }
})

test('an explicit filename selects the reader only for unrecognised URLs', async () => {
  expect(volumeFormat('https://x/data.nii.gz?v=1', 'test.mgh').ext).toBe('NII')
  expect(volumeFormat('/objects/abc?filename=a.nii', 'test.mgh').ext).toBe(
    'MGH',
  )
  const fetchMock = spyOn(globalThis, 'fetch').mockResolvedValueOnce(
    new Response(readDevImageBuffer('volumes/wm.mgz')),
  )
  const nv = new NiiVue()
  try {
    await nv.loadVolumes([
      { url: 'https://x.test/objects/abc', name: 'wm.mgz' },
    ])
    expect(nv.volumes[0].nVox3D).toBe(256 ** 3)
  } finally {
    fetchMock.mockRestore()
    nv.destroy()
  }
})

test('a streamed load matches the format reader', async () => {
  const server = serveDevImages()
  try {
    for (const [file, paired, reader] of [
      ['afni/DT_V1+orig.HEAD', 'afni/DT_V1+orig.BRIK.gz', afni],
      ['wm.mgz', '', mgh],
      ['hippo.nii.gz', '', nii],
    ] as const) {
      const pairedUrl = paired && server.url(`/volumes/${paired}`)
      const before = server.requests.length
      const streamed = await loadVolume(
        server.url(`/volumes/${file}`),
        pairedUrl || null,
      )
      // One GET per file: a failed stream would fall back and fetch again.
      expect(server.requests.length - before).toBe(paired ? 2 : 1)
      const whole = await reader.read(
        readDevImageBuffer(`volumes/${file}`),
        file,
        paired ? readDevImageBuffer(`volumes/${paired}`) : null,
      )
      const bytes = (img: ArrayBuffer | ArrayBufferView) =>
        Buffer.from(img instanceof ArrayBuffer ? img : img.buffer)
      expect(bytes(streamed.img).equals(bytes(whole.img))).toBe(true)
    }
  } finally {
    server.stop()
  }
})

test('an image over maxBytes is declined unread, not loaded whole', async () => {
  const file = await truncated4D()
  await expect(
    loadVolume(file, null, Infinity, 'trunc4d.nii.gz', FRAME),
  ).rejects.toBeInstanceOf(VolumeTooLargeError)
})

test('a deferred reload that returns fewer frames keeps the ones shown', async () => {
  const series = (frames: number) =>
    new Response(
      niftiBytes({
        dims: [4, 4, 4, frames],
        datatype: 'uint16',
        voxel: (i) => i,
      }),
    )
  // A shorter reply stands in for a reload cut to the memory available.
  const fetchMock = spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(series(10))
    .mockResolvedValueOnce(series(3))
  const nv = new NiiVue()
  try {
    await nv.loadVolumes([{ url: '/bold.nii', limitFrames4D: 5 }])
    const vol = nv.volumes[0]
    expect(await nv.setFrame4D(vol.id as string, 99)).toBe(4)
    expect(await nv.setFrame4D(vol.id as string, 99)).toBe(4) // already shown
    await nv.loadDeferred4DVolumes(vol.id as string)
    expect([vol.frame4D, vol.nFrame4D, vol.nTotalFrame4D]).toEqual([4, 5, 5])
    expect(vol.hdr.dims[4]).toBe(5)
    expect(vol.img?.length).toBe(320)
  } finally {
    fetchMock.mockRestore()
    nv.destroy()
  }
})
