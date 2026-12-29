import { describe, expect, test } from 'bun:test'
import * as nifti from 'nifti-reader-js'
import { pairedImageUrlCandidates, resolvePairedImage } from './pairedImage'
import { read } from './readers/nii'

/** A fetch stand-in that serves `files` by URL and 404s everything else. */
function fakeFetch(files: Record<string, BodyInit>): {
  fetch: typeof fetch
  requested: string[]
} {
  const requested: string[] = []
  const impl = async (input: RequestInfo | URL): Promise<Response> => {
    const url = String(input)
    requested.push(url)
    const body = files[url]
    return body === undefined
      ? new Response('not found', { status: 404 })
      : new Response(body, { status: 200 })
  }
  return { fetch: impl as typeof fetch, requested }
}

describe('pairedImageUrlCandidates', () => {
  test('pairsAHeadWithBrikThenBrikGz', () => {
    expect(pairedImageUrlCandidates('/volumes/afni/DT_FA+orig.HEAD')).toEqual([
      '/volumes/afni/DT_FA+orig.BRIK',
      '/volumes/afni/DT_FA+orig.BRIK.gz',
    ])
  })

  test('keepsALowercaseExtensionLowercase', () => {
    expect(pairedImageUrlCandidates('data/anat+tlrc.head')).toEqual([
      'data/anat+tlrc.brik',
      'data/anat+tlrc.brik.gz',
    ])
  })

  test('pairsANiftiHdrWithImgInTheSameCase', () => {
    expect(pairedImageUrlCandidates('/v/t1.hdr')).toEqual([
      '/v/t1.img',
      '/v/t1.img.gz',
    ])
    expect(pairedImageUrlCandidates('/v/T1.HDR')[0]).toBe('/v/T1.IMG')
  })

  test('carriesAQueryStringAndFragmentToEachCandidate', () => {
    expect(
      pairedImageUrlCandidates('https://x.org/a/epi+orig.HEAD?token=abc#v1'),
    ).toEqual([
      'https://x.org/a/epi+orig.BRIK?token=abc#v1',
      'https://x.org/a/epi+orig.BRIK.gz?token=abc#v1',
    ])
  })

  test('ignoresHeadInTheQueryOrDirectory', () => {
    expect(pairedImageUrlCandidates('/HEAD/brain.nii.gz')).toEqual([])
    expect(pairedImageUrlCandidates('/brain.nii.gz?f=x.HEAD')).toEqual([])
    expect(pairedImageUrlCandidates('/brain.HEADER')).toEqual([])
  })
})

describe('resolvePairedImage', () => {
  const head = '/v/epi+orig.HEAD'

  test('usesTheBrikWhenItExists', async () => {
    const { fetch, requested } = fakeFetch({ '/v/epi+orig.BRIK': 'x' })
    expect(await resolvePairedImage(head, null, fetch)).toBe('/v/epi+orig.BRIK')
    expect(requested).toEqual(['/v/epi+orig.BRIK'])
  })

  test('fallsBackToTheBrikGzWhenTheBrikIsMissing', async () => {
    const { fetch, requested } = fakeFetch({ '/v/epi+orig.BRIK.gz': 'x' })
    expect(await resolvePairedImage(head, undefined, fetch)).toBe(
      '/v/epi+orig.BRIK.gz',
    )
    expect(requested).toEqual(['/v/epi+orig.BRIK', '/v/epi+orig.BRIK.gz'])
  })

  test('fallsBackWhenTheBrikProbeThrows', async () => {
    const impl = (async (input: RequestInfo | URL) => {
      if (String(input).endsWith('.BRIK')) throw new TypeError('network')
      return new Response('x', { status: 200 })
    }) as typeof fetch
    expect(await resolvePairedImage(head, null, impl)).toBe(
      '/v/epi+orig.BRIK.gz',
    )
  })

  test('skipsAnHtmlFallbackPageServedForAMissingBrik', async () => {
    const impl = (async (input: RequestInfo | URL) =>
      String(input).endsWith('.BRIK')
        ? new Response('<!doctype html>', {
            status: 200,
            headers: { 'content-type': 'text/html; charset=utf-8' },
          })
        : new Response('x', { status: 200 })) as typeof fetch
    expect(await resolvePairedImage(head, null, impl)).toBe(
      '/v/epi+orig.BRIK.gz',
    )
  })

  test('keepsTheQueryStringOnTheResolvedUrl', async () => {
    const { fetch } = fakeFetch({ '/v/epi+orig.BRIK.gz?sig=1': 'x' })
    expect(await resolvePairedImage(`${head}?sig=1`, null, fetch)).toBe(
      '/v/epi+orig.BRIK.gz?sig=1',
    )
  })

  test('returnsNullWhenNeitherDataFileExists', async () => {
    const { fetch } = fakeFetch({})
    expect(await resolvePairedImage(head, null, fetch)).toBeNull()
  })

  test('anExplicitUrlImageDataWinsWithoutProbing', async () => {
    const { fetch, requested } = fakeFetch({ '/v/epi+orig.BRIK': 'x' })
    expect(await resolvePairedImage(head, '/elsewhere/data.BRIK', fetch)).toBe(
      '/elsewhere/data.BRIK',
    )
    expect(requested).toEqual([])
  })

  test('doesNotProbeForOtherFormatsOrFiles', async () => {
    const { fetch, requested } = fakeFetch({})
    expect(await resolvePairedImage('/v/t1.nii.gz', null, fetch)).toBeNull()
    const file = new File(['x'], 'epi+orig.HEAD')
    expect(await resolvePairedImage(file, null, fetch)).toBeNull()
    expect(requested).toEqual([])
  })
})

describe('NIfTI pair', () => {
  const voxels = new Uint8Array(24).fill(1, 0, 2)
  // Those voxels as gzip: also 24 bytes, so the length does not tell them apart.
  const gzipped = new Uint8Array([
    31, 139, 8, 0, 0, 0, 0, 0, 0, 19, 99, 100, 100, 192, 10, 0, 211, 69, 151,
    185, 24, 0, 0, 0,
  ])

  test.each([
    ['NIfTI-1', () => new nifti.NIFTI1(), 'ni1', 'n+1', 352],
    ['NIfTI-2', () => new nifti.NIFTI2(), 'ni2', 'n+2', 544],
  ] as const)('reads %s, and keeps a single-file header', async (_, create, magic, savedMagic, savedOffset) => {
    const hdr = create()
    hdr.littleEndian = true
    hdr.dims = [3, 4, 3, 2, 1, 1, 1, 1]
    hdr.datatypeCode = 2
    hdr.numBitsPerVoxel = 8
    hdr.magic = magic
    hdr.extensionFlag = [1, 0, 0, 0]
    hdr.addExtension(new nifti.NIFTIEXTENSION(16, 6, new ArrayBuffer(8), true))
    hdr.vox_offset = 0 // into the .img, so not past the extension
    for (const data of [voxels, gzipped]) {
      const vol = await read(hdr.toArrayBuffer(true), undefined, data.buffer)
      expect(new Uint8Array(vol.img as ArrayBuffer)).toEqual(voxels)
      expect(vol.hdr.magic.slice(0, 3)).toBe(savedMagic)
      expect(vol.hdr.vox_offset).toBe(savedOffset)
      expect((vol.hdr as nifti.NIFTI1).extensions[0].ecode).toBe(6)
    }
  })
})

test('an Analyze pair loads with an unknown orientation', async () => {
  const header = new DataView(new ArrayBuffer(348))
  header.setInt32(0, 348)
  for (const [i, d] of [3, 2, 1, 1].entries()) header.setInt16(40 + 2 * i, d)
  header.setInt16(70, 4) // int16
  header.setInt16(72, 16)
  for (const i of [1, 2, 3]) header.setFloat32(76 + 4 * i, i)
  header.setFloat32(112, 0.5) // SPM's scale
  // orient and originator, which NIfTI would read as its transform codes.
  for (const at of [252, 254, 256, 258]) header.setInt16(at, 1)
  header.setUint8(344, 0x6e) // smin, starting like NIfTI's magic
  const voxels = Uint8Array.of(0, 1, 1, 0)

  const { hdr, img, isOrientationUnknown } = await read(
    header.buffer,
    'a.hdr',
    voxels.buffer,
  )
  expect(isOrientationUnknown).toBe(true)
  expect([hdr.qform_code, hdr.sform_code, hdr.scl_slope]).toEqual([0, 0, 0.5])
  expect(hdr.xyzt_units).toBe(16) // ms
  expect(hdr.affine).toEqual([
    [1, 0, 0, 0],
    [0, 2, 0, 0],
    [0, 0, 3, 0],
    [0, 0, 0, 1],
  ])
  expect([...new Int16Array(img as ArrayBuffer)]).toEqual([1, 256])
})
