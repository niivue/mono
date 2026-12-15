import { describe, expect, test } from 'bun:test'
import type { NVSlideManifest, SlideTileSource } from '@niivue/niivue'
import {
  FITS_LIMITS,
  type FitsFile,
  type FitsLimits,
  openFits,
  openFitsImage,
} from './fits'
import { fitsSky } from './fitsSky'
import { openSlide, resolveSlideSource } from './open'

type Header = Record<string, string | number>
type Write = (view: DataView, offset: number, value: number) => void

const i16: Write = (v, o, x) => v.setInt16(o, x)
const f32: Write = (v, o, x) => v.setFloat32(o, x)

/** A header and its big-endian samples, each padded to a 2880-byte block. */
function hdu(
  header: Header,
  values: number[] = [],
  write: Write = i16,
): Uint8Array<ArrayBuffer> {
  const cards = Object.entries(header).map(([key, value]) =>
    `${key.padEnd(8)}= ${value}`.padEnd(80),
  )
  const text = [...cards, 'END'.padEnd(80)].join('')
  const start = Math.ceil(text.length / 2880) * 2880
  const size = Math.abs(Number(header.BITPIX)) / 8
  const body = Math.ceil((values.length * size) / 2880) * 2880
  const bytes = new Uint8Array(start + body)
  bytes.fill(32, 0, start)
  bytes.set(new TextEncoder().encode(text))
  const view = new DataView(bytes.buffer, start)
  for (const [i, value] of values.entries()) write(view, i * size, value)
  return bytes
}

const join = (...parts: Uint8Array[]) =>
  new Uint8Array(Buffer.concat(parts)) as Uint8Array<ArrayBuffer>

const EMPTY = hdu({ SIMPLE: 'T', BITPIX: 8, NAXIS: 0 })
// 5 rows of 4 bytes and a heap of 2900: two blocks, not one.
const TABLE = hdu(
  {
    XTENSION: "'BINTABLE'",
    BITPIX: 8,
    NAXIS: 2,
    NAXIS1: 4,
    NAXIS2: 5,
    PCOUNT: 2900,
    GCOUNT: 1,
    EXTNAME: "'events / it''s'",
  },
  Array(2920).fill(0),
  (v, o, x) => v.setUint8(o, x),
)
const IMAGE = hdu(
  {
    XTENSION: "'IMAGE   '",
    BITPIX: 16,
    NAXIS: 2,
    NAXIS1: 3,
    NAXIS2: 2,
    BSCALE: '5.0D-1',
    BZERO: 100,
    BLANK: -1,
    EXTNAME: "'SCI     '",
  },
  [2, -1, 4, 6, 8, 258],
)
const FILE = join(EMPTY, TABLE, IMAGE)

const asFile = (bytes: Uint8Array<ArrayBuffer>, name = 'a.fits') =>
  new File([bytes], name)

async function samples(
  source: SlideTileSource,
  manifest: NVSlideManifest = source.manifest,
  level = 0,
  tile = 0,
): Promise<number[]> {
  const l = manifest.levels[level]
  const t = l?.tiles[tile]
  if (!l || !t) throw new Error('no such tile')
  const bytes = await source.fetchTileBytes(l, t, 't')
  return [...new Float32Array(bytes.slice().buffer)]
}

/** A server of `bytes`, recording the Range of each request. */
function server(
  bytes: Uint8Array<ArrayBuffer>,
  {
    hasRange = true,
    trim = 0,
    cap = Number.POSITIVE_INFINITY,
    aligned = false,
    exposed = false,
  } = {},
) {
  const ranges: (string | null)[] = []
  const state = { trim }
  const fetch = async (_url: string, init?: RequestInit) => {
    init?.signal?.throwIfAborted()
    const range = new Headers(init?.headers).get('Range')
    ranges.push(range)
    const m = /bytes=(\d+)-(\d+)/.exec(range ?? '')
    if (!m || !hasRange) return new Response(bytes)
    const start = Number(m[1])
    // Past the end: a 416, which cross-origin often lacks CORS headers.
    if (start >= bytes.length) throw new TypeError('Failed to fetch')
    // A cap counts from the start, or stops at the next multiple of `cap`.
    const stop = aligned ? (Math.floor(start / cap) + 1) * cap : start + cap
    const end = Math.min(bytes.length, Number(m[2]) + 1, stop) - state.trim
    // Content-Range is hidden from a page on another origin unless exposed.
    const headers: HeadersInit = exposed
      ? { 'Content-Range': `bytes ${start}-${end - 1}/${bytes.length}` }
      : {}
    return new Response(bytes.slice(start, end), { status: 206, headers })
  }
  return { fetch, ranges, state }
}

describe('reading FITS', () => {
  test('an image after an empty primary and a table with a heap', async () => {
    const { candidates, skipped } = await openSlide(asFile(FILE))
    expect(skipped).toEqual([
      { label: "a.fits HDU 1 events / it's", reason: 'a table' },
    ])
    const source = await candidates[0]?.open()
    expect(source?.descriptor?.params?.slide).toBe('2')
    expect(source?.manifest.displayYAxis).toBe('up')
    expect(await samples(source as SlideTileSource)).toEqual([
      101,
      Number.NaN,
      102,
      103,
      104,
      229,
    ])
  })

  test('fpack Rice tiles span planes, with cropped edges and integer calibration', async () => {
    // fpack -r -t 3,2,2 on a 4 x 3 x 2 int16 cube.
    const table = hdu({
      XTENSION: "'BINTABLE'",
      BITPIX: 8,
      NAXIS: 2,
      NAXIS1: 8,
      NAXIS2: 4,
      PCOUNT: 51,
      TFIELDS: 1,
      TTYPE1: "'COMPRESSED_DATA'",
      TFORM1: "'1PB(26)'",
      ZIMAGE: 'T',
      ZCMPTYPE: "'RICE_1'",
      ZNAME1: "'BYTEPIX'",
      ZVAL1: 2,
      ZBITPIX: 16,
      ZNAXIS: 3,
      ZNAXIS1: 4,
      ZNAXIS2: 3,
      ZNAXIS3: 2,
      ZTILE1: 3,
      ZTILE2: 2,
      ZTILE3: 2,
      BLANK: -32000,
      BSCALE: 2,
      BZERO: 50,
    })
    const payload = Buffer.from(
      '0000001a000000000000000a0000001a0000000b00000024000000040000002ffffde80023ee8f9e00201d0080e833f4b4a392c3c0e9000c4940fff6d800409898b15e30000c98041a0c0aa14d1270ffeb581e',
      'hex',
    )
    const heap = new Uint8Array(2880)
    heap.set(payload)
    const file = await openFits(
      asFile(join(EMPTY, table, heap), 'cube.fits.fz'),
    )
    const source = await openFitsImage(
      file,
      file.images[0],
      'cube',
      undefined,
      { ...FITS_LIMITS, plane: 0 },
    )
    try {
      expect(
        await samples(source, await source.preparePlane({ z: 0, t: 0 })),
      ).toEqual([44, 1050, 50, 30, 52, Number.NaN, 62, 68, 74, 80, 86, 8])
      expect(
        await samples(source, await source.preparePlane({ z: 1, t: 0 })),
      ).toEqual([
        -7950, 1550, 134, 9050, 250, 248, 834, -650, 1450, 860, 52, 54,
      ])
    } finally {
      source.dispose()
    }
  })

  // Astropy's CompImageHDU on 5 x 4 floats in two tiles: an exact 0, a NaN.
  test.each([
    [
      'dithered Rice',
      {
        NAXIS1: 32,
        PCOUNT: 23,
        TFIELDS: 4,
        TTYPE2: "'GZIP_COMPRESSED_DATA'",
        TFORM2: "'1PB(0)'",
        TTYPE3: "'ZSCALE'",
        TFORM3: "'1D'",
        TTYPE4: "'ZZERO'",
        TFORM4: "'1D'",
        ZCMPTYPE: "'RICE_1'",
        ZNAME1: "'BYTEPIX'",
        ZVAL1: 4,
        ZQUANTIZ: "'SUBTRACTIVE_DITHER_2'",
        ZDITHER0: 77,
        ZBLANK: -2147483648,
      },
      '0000000c0000000000000000000000003fe000000000000041cffffffd4000000000000b0000000c00000000000000003fe000000000000041d000000089dfa2800000212c2d745caf4447a080000010240f3916efbde0',
      [
        11.193161964416504,
        12.476512908935547,
        10.746960639953613,
        6.162013053894043,
        12.95032024383545,
        11.534046173095703,
        8.208746910095215,
        0,
        11.062345504760742,
        10.831896781921387,
        10.140810012817383,
        Number.NaN,
        7.577314853668213,
        9.696274757385254,
        8.553679466247559,
        11.949113845825195,
        10.023175239562988,
        9.273048400878906,
        7.880542278289795,
        9.036233901977539,
      ],
    ],
    [
      'lossless shuffled GZIP',
      { NAXIS1: 8, PCOUNT: 120, TFIELDS: 1, ZCMPTYPE: "'GZIP_2'" },
      '0000003d000000000000003b0000003d1f8b0800c3921d6b02ff737474747074746470743470d73fe46dcac660a837ade0ced3d25c4b867ab92eeecc39ccbcaf19eef90200918a9a84280000001f8b0800c3921d6b02ff73ac777004010747c5033f25386c1405bf08c732f8e8dddef7e2dbfbe58e0c2fb476cc97f6be381f0003fed5de28000000',
      [
        11.036752700805664,
        12.46485424041748,
        10.991311073303223,
        6.09052848815918,
        12.71606731414795,
        11.339123725891113,
        8.389140129089355,
        0,
        11.093717575073242,
        10.882397651672363,
        10.085267066955566,
        Number.NaN,
        7.790637969970703,
        9.511270523071289,
        8.553642272949219,
        11.796538352966309,
        10.119166374206543,
        9.12263011932373,
        7.6542744636535645,
        9.228423118591309,
      ],
    ],
  ] as [
    string,
    Header,
    string,
    number[],
  ][])('%s floats match Astropy', async (_name, header, hex, expected) => {
    const table = hdu({
      XTENSION: "'BINTABLE'",
      BITPIX: 8,
      NAXIS: 2,
      NAXIS2: 2,
      TTYPE1: "'COMPRESSED_DATA'",
      TFORM1: "'1PB'",
      ZIMAGE: 'T',
      ZBITPIX: -32,
      ZNAXIS: 2,
      ZNAXIS1: 5,
      ZNAXIS2: 4,
      ZTILE1: 5,
      ZTILE2: 2,
      ...header,
    })
    const heap = new Uint8Array(2880)
    heap.set(Buffer.from(hex, 'hex'))
    const { candidates } = await openSlide(
      asFile(join(EMPTY, table, heap), 'a.fits.fz'),
    )
    const actual = await samples(
      (await candidates[0]?.open()) as SlideTileSource,
    )
    for (const [i, value] of expected.entries())
      if (Number.isNaN(value)) expect(actual[i]).toBeNaN()
      else expect(actual[i]).toBeCloseTo(value, 5)
  })

  test('a 64-bit blank is compared before rounding', async () => {
    const blank = -(2n ** 62n)
    const bytes = hdu(
      {
        SIMPLE: 'T',
        BITPIX: 64,
        NAXIS: 2,
        NAXIS1: 2,
        NAXIS2: 2,
        BLANK: String(blank),
        BZERO: String(2n ** 62n),
      },
      [0, 1, 2, 3],
      (v, o, i) => v.setBigInt64(o, blank + BigInt(i)),
    )
    const { candidates } = await openSlide(asFile(bytes))
    expect(
      await samples((await candidates[0]?.open()) as SlideTileSource),
    ).toEqual([Number.NaN, 1, 2, 3])
  })

  test('a server that ignores Range is asked once', async () => {
    const { fetch, ranges } = server(FILE, { hasRange: false })
    const { candidates } = await openSlide(
      'https://h.test/cutout?format=fits',
      { fetch },
    )
    await samples((await candidates[0]?.open()) as SlideTileSource)
    expect(ranges).toHaveLength(1)
  })

  test('a file cut short keeps the images before the cut', async () => {
    const open = (bytes: Uint8Array<ArrayBuffer>) =>
      openFits('https://h.test/a.fits', server(bytes).fetch)
    const second = join(FILE, IMAGE)
    // All pixels of the last image, without the padding after them.
    const unpadded = second.length - 2880 + 12
    expect((await open(second.slice(0, unpadded))).images).toHaveLength(2)
    const cut = await open(second.slice(0, unpadded - 1))
    expect(cut.images.map((i) => i.hdu)).toEqual([2])
    expect(cut.skipped.at(-1)).toEqual({
      label: 'HDU 3',
      reason: 'the file is cut short',
    })
    await expect(open(FILE.slice(0, FILE.length - 2880))).rejects.toThrow(
      'cut short',
    )
    // Its size is known, so the image after it is found.
    const bad = IMAGE.slice()
    const card = new TextDecoder('latin1').decode(bad).indexOf('BSCALE')
    bad.set(new TextEncoder().encode('BSCALE  = NaN'.padEnd(80)), card)
    const passed = await open(join(EMPTY, bad, IMAGE))
    expect(passed.images.map((i) => i.hdu)).toEqual([2])
    expect(passed.skipped).toEqual([
      { label: 'HDU 1', reason: 'BSCALE is NaN' },
    ])
  })

  test('gzip is inflated up to the limit', async () => {
    const zipped = new Uint8Array(Bun.gzipSync(FILE))
    const limits = { ...FITS_LIMITS, wholeFile: FILE.length }
    const open = (l: FitsLimits) =>
      openFits(asFile(zipped, 'a.fits.gz'), undefined, undefined, l)
    expect((await open(limits)).images[0]?.hdu).toBe(2)
    await expect(
      open({ ...limits, wholeFile: FILE.length - 1 }),
    ).rejects.toThrow('over')
  })

  test('mixed files keep their order, and a bad one is reported', async () => {
    const { candidates, skipped } = await openSlide([
      asFile(FILE, 'b.fits'),
      asFile(EMPTY, 'bad.fits'),
      asFile(IMAGE, 'not-fits.dat'),
      asFile(FILE, 'a.fits'),
    ])
    expect(candidates.map((c) => c.label)).toEqual(['b.fits', 'a.fits'])
    expect(skipped?.map((s) => s.label)).toContain('bad.fits')
  })

  test('a saved scene reopens its HDU', async () => {
    const second = hdu(
      { XTENSION: "'IMAGE'", BITPIX: 16, NAXIS: 2, NAXIS1: 2, NAXIS2: 2 },
      [1, 2, 3, 4],
    )
    const { fetch } = server(join(FILE, second))
    const { candidates } = await openSlide('https://h.test/a.fits', { fetch })
    const saved = JSON.parse(
      JSON.stringify((await candidates[1]?.open())?.descriptor),
    )
    const context = { signal: new AbortController().signal, slide: true }
    const reopen = (slide: string) =>
      resolveSlideSource({ fetch })(
        { ...saved, params: { ...saved.params, slide } },
        context as never,
      ) as Promise<SlideTileSource>
    expect(saved.params.slide).toBe('3')
    expect(await samples(await reopen('3'))).toEqual([1, 2, 3, 4])
    await expect(reopen('1')).rejects.toThrow('no image in HDU 1')
  })
})

describe('zoom levels', () => {
  // 1025 x 515 x 2 float32: odd sizes, 3 levels, a value naming its position.
  const [W, H] = [1025, 515]
  const at = (x: number, y: number, z: number) => x + 2000 * y + 5e6 * z
  const big = hdu(
    { SIMPLE: 'T', BITPIX: -32, NAXIS: 3, NAXIS1: W, NAXIS2: H, NAXIS3: 2 },
    Array.from({ length: W * H * 2 }, (_, i) =>
      at(i % W, Math.floor(i / W) % H, Math.floor(i / W / H)),
    ),
    f32,
  )
  const open = (file: FitsFile, limits: Partial<FitsLimits> = {}) => {
    const [image] = file.images
    if (!image) throw new Error('no image')
    return openFitsImage(file, image, 'big', undefined, {
      ...FITS_LIMITS,
      ...limits,
    })
  }
  const streamed = { plane: 0, band: 64 * W * 4 }

  test('a streamed plane agrees with a whole one at full size', async () => {
    const file = await openFits(asFile(big))
    const whole = await open(file)
    // Also with rows too wide for one read.
    for (const limits of [streamed, { plane: 0, band: 1000 }]) {
      const source = await open(file, limits)
      for (const z of [0, 1]) {
        const a = await whole.preparePlane({ z, t: 0 })
        const b = await source.preparePlane({ z, t: 0 })
        for (let tile = 0; tile < 6; tile++)
          expect(await samples(source, b, 0, tile)).toEqual(
            await samples(whole, a, 0, tile),
          )
      }
    }
  })

  test('coarse levels: means of a whole plane, samples of a streamed one', async () => {
    const file = await openFits(asFile(big))
    const whole = await open(file)
    const a = await whole.preparePlane({ z: 0, t: 0 })
    expect((await samples(whole, a, 1))[0]).toBe(at(0.5, 0.5, 0))
    // Level 1 is 513 x 258: its last tile is the column and rows at the edge.
    const edge = await samples(whole, a, 1, 1)
    expect(edge[edge.length - 1]).toBe(at(1024, 514, 0))

    const source = await open(file, streamed)
    const b = await source.preparePlane({ z: 0, t: 0 })
    const level2 = await samples(source, b, 2)
    expect(level2[257 * 10 + 7]).toBe(at(28, 40, 0))
  })

  test('tiles side by side share a read that one of them abandons', async () => {
    const { fetch, ranges } = server(big)
    const source = await open(
      await openFits('https://h.test/a.fits', fetch),
      streamed,
    )
    const manifest = await source.preparePlane({ z: 0, t: 0 })
    const [level] = manifest.levels
    if (!level?.tiles[0] || !level.tiles[1]) throw new Error('no tiles')
    const before = ranges.length
    const abort = new AbortController()
    const left = source.fetchTileBytes(level, level.tiles[0], 'l', abort.signal)
    const right = samples(source, manifest, 0, 1)
    abort.abort()
    await expect(left).rejects.toThrow()
    expect((await right)[0]).toBe(at(512, 0, 0))
    expect(ranges.length - before).toBe(8) // 512 rows, 64 a read
  })

  test('a server that caps each reply is asked for the rest', async () => {
    // Content-Range hidden; then visible, with replies ending on 4 KiB blocks.
    for (const options of [
      { cap: 4096 },
      { cap: 4096, aligned: true, exposed: true },
    ]) {
      const { fetch } = server(big, options)
      const source = await open(
        await openFits('https://h.test/a.fits', fetch),
        streamed,
      )
      const manifest = await source.preparePlane({ z: 0, t: 0 })
      expect((await samples(source, manifest, 0, 1))[0]).toBe(at(512, 0, 0))
    }
  })

  test('a short reply fails its tile, and the next try reads again', async () => {
    const { fetch, state } = server(big)
    const source = await open(
      await openFits('https://h.test/a.fits', fetch),
      streamed,
    )
    const manifest = await source.preparePlane({ z: 0, t: 0 })
    state.trim = 1
    await expect(samples(source, manifest)).rejects.toThrow('truncated')
    state.trim = 0
    expect((await samples(source, manifest))[1]).toBe(1)
  })
})

describe('sky coordinates', () => {
  // Values from Astropy's WCS.wcs_pix2world(x, y, 1).
  const cases: [string, Record<string, string>, number[][]][] = [
    [
      'rotated TAN across RA 0',
      {
        CTYPE1: 'RA---TAN',
        CTYPE2: 'DEC--TAN',
        CRVAL1: '359.9',
        CRVAL2: '60',
        CRPIX1: '10',
        CRPIX2: '20',
        CDELT1: '-0.1',
        CDELT2: '0.1',
        CROTA2: '30',
      },
      [
        [3.2344387016828477, 58.761694839338396],
        [347.18474799544254, 63.158571970054695],
      ],
    ],
    [
      'sheared SIN far from its centre',
      {
        CTYPE1: 'RA---SIN',
        CTYPE2: 'DEC--SIN',
        CRVAL1: '10',
        CRVAL2: '-30',
        CRPIX1: '1',
        CRPIX2: '1',
        CDELT1: '-0.5',
        CDELT2: '0.5',
        PC1_2: '0.25',
      },
      [
        [10, -30],
        [335.85217526384906, 21.127206481499716],
      ],
    ],
  ]
  test.each(cases)('%s', (_name, header, expected) => {
    const cards = new Map(Object.entries(header))
    const sky = fitsSky(cards)
    for (const [i, [x, y]] of [
      [1, 1],
      [41, 81],
    ].entries()) {
      const [ra, dec] = sky?.(x as number, y as number) ?? []
      expect(ra).toBeCloseTo(expected[i]?.[0] as number, 9)
      expect(dec).toBeCloseTo(expected[i]?.[1] as number, 9)
    }
    // A distortion it does not apply: no coordinates, not wrong ones.
    expect(fitsSky(new Map([...cards, ['A_ORDER', '2']]))).toBeNull()
  })
})
