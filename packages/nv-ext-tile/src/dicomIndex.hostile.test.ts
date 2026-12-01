import { describe, expect, test } from 'bun:test'
import { NVSlide } from '@niivue/niivue'
import {
  indexDicomWsiOnThread,
  type SlideIndexLevel,
  type SlideIndexSlide,
  tileMap,
} from './dicomIndex'
import { DicomWsiSource } from './dicomWsiSource'
import { manifestFromIndex } from './hostedManifest'

// Hostile and malformed inputs, built byte by byte here (explicit VR little
// endian), so each test states exactly what is wrong with its file.

const LONG = new Set('OB OD OF OL OV OW SQ SV UC UN UR UT UV'.split(' '))
const UNDEF = 0xffffffff
const cat = (...parts: Uint8Array[]): Uint8Array<ArrayBuffer> => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let o = 0
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out
}
const le = (n: number, bytes: number): Uint8Array => {
  const b = new Uint8Array(bytes)
  for (let i = 0; i < bytes; i++) b[i] = Math.floor(n / 2 ** (8 * i)) & 0xff
  return b
}
const tag = (g: number, e: number) => cat(le(g, 2), le(e, 2))
/** An element; `length` overrides the value's length (to lie about it). */
function el(
  g: number,
  e: number,
  vr: string,
  value: Uint8Array,
  length = value.length,
): Uint8Array {
  const v = new TextEncoder().encode(vr)
  return LONG.has(vr)
    ? cat(tag(g, e), v, new Uint8Array(2), le(length, 4), value)
    : cat(tag(g, e), v, le(length, 2), value)
}
const str = (s: string, pad = ' ') =>
  new TextEncoder().encode(s.length % 2 ? s + pad : s)
const item = (...content: Uint8Array[]) =>
  cat(
    tag(0xfffe, 0xe000),
    le(UNDEF, 4),
    ...content,
    tag(0xfffe, 0xe00d),
    le(0, 4),
  )
const sq = (g: number, e: number, items: Uint8Array[]) =>
  cat(
    el(g, e, 'SQ', new Uint8Array(0), UNDEF),
    ...items,
    tag(0xfffe, 0xe0dd),
    le(0, 4),
  )
/** A frame's payload: FF D8 <label> FF D9, so a tile's bytes name its frame. */
const payload = (k: number) => new Uint8Array([0xff, 0xd8, k, k, 0xff, 0xd9])
const fragment = (bytes: Uint8Array) =>
  cat(tag(0xfffe, 0xe000), le(bytes.length, 4), bytes)
function pixelData(frames: Uint8Array[], bot?: number[]): Uint8Array {
  const table = bot ? cat(...bot.map((o) => le(o, 4))) : new Uint8Array(0)
  return cat(
    el(0x7fe0, 0x0010, 'OB', new Uint8Array(0), UNDEF),
    tag(0xfffe, 0xe000),
    le(table.length, 4),
    table,
    ...frames.map(fragment),
    tag(0xfffe, 0xe0dd),
    le(0, 4),
  )
}
/** A 2 x 2-tile VOLUME level (16-px tiles), overridable element by element. */
function dicom(
  over: Record<string, Uint8Array | null> = {},
  pixel: Uint8Array = pixelData([0, 1, 2, 3].map(payload)),
): File {
  const els: Record<string, Uint8Array | null> = {
    imageType: el(0x0008, 0x0008, 'CS', str('ORIGINAL\\PRIMARY\\VOLUME\\NONE')),
    sop: el(0x0008, 0x0018, 'UI', str('1.2.9.1', '\0')),
    study: el(0x0020, 0x000d, 'UI', str('1.2.9.2', '\0')),
    series: el(0x0020, 0x000e, 'UI', str('1.2.9.3', '\0')),
    org: el(0x0020, 0x9311, 'CS', str('TILED_FULL')),
    photometric: el(0x0028, 0x0004, 'CS', str('YBR_FULL_422')),
    frames: el(0x0028, 0x0008, 'IS', str('4')),
    rows: el(0x0028, 0x0010, 'US', le(16, 2)),
    columns: el(0x0028, 0x0011, 'US', le(16, 2)),
    totalColumns: el(0x0048, 0x0006, 'UL', le(32, 4)),
    totalRows: el(0x0048, 0x0007, 'UL', le(32, 4)),
    ...over,
  }
  const meta = el(0x0002, 0x0010, 'UI', str('1.2.840.10008.1.2.4.50', '\0'))
  const body = Object.values(els).filter((e): e is Uint8Array => e !== null)
  const bytes = cat(new Uint8Array(128), str('DICM'), meta, ...body, pixel)
  return new File(
    [bytes.buffer as ArrayBuffer],
    `${Object.keys(over).join('-') || 'good'}.dcm`,
    {
      lastModified: 1,
    },
  )
}

/** Plane Position (Slide) Sequence holding these ZOffsets (µm). */
const zSeq = (...zs: string[]) =>
  sq(
    0x0048,
    0x021a,
    zs.map((z) => item(el(0x0040, 0x074a, 'DS', str(z)))),
  )
const planesOf = (idx: Awaited<ReturnType<typeof indexDicomWsiOnThread>>) =>
  idx.slides.map((s) => [
    s.focalPlane,
    s.levels.map((l) => [l.width, l.frames.offset.length, l.duplicates]),
  ])

const reasons = async (file: File) =>
  (await indexDicomWsiOnThread([file])).skipped.map((s) => s.reason)

/** Each present tile's payload label, row-major, -1 for a hole. */
async function tileLabels(slide: SlideIndexSlide, files: File[]) {
  const source = new DicomWsiSource(slide, files)
  const level = source.manifest.levels[0]
  if (!level) throw new Error('no level')
  return Promise.all(
    level.tiles.map(async (t) =>
      t ? ((await source.fetchTileBytes(level, t, ''))[2] as number) : -1,
    ),
  )
}

describe('indexDicomWsiOnThread on hostile input', () => {
  test('a read that returns no bytes (a file shrunk under us) is skipped, not looped on', async () => {
    const good = dicom()
    const empty = async () => new Uint8Array(0)
    const idx = await indexDicomWsiOnThread([good], undefined, empty)
    expect(idx.skipped.map((s) => s.reason)).toEqual(['malformed'])
    expect(idx.skipped[0]?.message).toContain('no bytes at 0')
  }, 2000)

  test('one bad file never costs the others their slides', async () => {
    const good = dicom()
    const bad = dicom({ rows: el(0x0028, 0x0010, 'US', new Uint8Array(0)) }) // an empty US
    const idx = await indexDicomWsiOnThread([bad, good])
    expect(idx.slides).toHaveLength(1)
    expect(idx.skipped.map((s) => [s.file, s.reason])).toEqual([
      ['rows.dcm', 'malformed'],
    ])
  })

  test('deeply nested sequences are refused quickly, in bounded memory', async () => {
    // sq(item(sq(item(...)))) built as all openers then all closers; nesting
    // by repeated cat() is quadratic and times out on CI.
    const open = cat(
      el(0x0009, 0x0010, 'SQ', new Uint8Array(0), UNDEF),
      tag(0xfffe, 0xe000),
      le(UNDEF, 4),
    )
    const close = cat(
      tag(0xfffe, 0xe00d),
      le(0, 4),
      tag(0xfffe, 0xe0dd),
      le(0, 4),
    )
    const depth = 20000
    const nest = cat(...Array(depth).fill(open), ...Array(depth).fill(close))
    const file = dicom({ nest })
    expect(file.size).toBeGreaterThan(700_000)
    expect(await reasons(file)).toEqual(['malformed'])
  })

  test('a frame count or grid that the file cannot hold is malformed', async () => {
    for (const frames of ['1000000000', '-1', '1.5', 'abc'])
      expect(
        await reasons(dicom({ frames: el(0x0028, 0x0008, 'IS', str(frames)) })),
      ).toEqual(['malformed'])
  })

  test('a level past the tile cap says it is too large, with its sizes', async () => {
    // About 1 TB of RGB at 256-px tiles: 2344 x 2344 tiles, over 2^22.
    const idx = await indexDicomWsiOnThread([
      dicom({
        rows: el(0x0028, 0x0010, 'US', le(256, 2)),
        columns: el(0x0028, 0x0011, 'US', le(256, 2)),
        totalColumns: el(0x0048, 0x0006, 'UL', le(600000, 4)),
        totalRows: el(0x0048, 0x0007, 'UL', le(600000, 4)),
      }),
    ])
    expect(idx.skipped.map((k) => [k.reason, k.message])).toEqual([
      [
        'too-large',
        '600000 x 600000 px in 256 x 256-px tiles is 5494336 tiles, over the 4194304 a level may hold',
      ],
    ])
  })

  test('an undefined-length UN element is skipped as an implicit VR sequence', async () => {
    // PS3.5 6.2.2: its items are implicit VR little endian, so tag + 4-byte
    // length; one value holds the bytes of a sequence delimiter.
    const implicit = (
      g: number,
      e: number,
      value: Uint8Array,
      length = value.length,
    ) => cat(tag(g, e), le(length, 4), value)
    const un = cat(
      el(0x0011, 0x1010, 'UN', new Uint8Array(0), UNDEF),
      item(
        implicit(0x0011, 0x1011, new Uint8Array([0xfe, 0xff, 0xdd, 0xe0])),
        implicit(0x0011, 0x1012, new Uint8Array(0), UNDEF),
        fragment(new Uint8Array([1, 2, 3, 4])),
        item(implicit(0x0011, 0x1013, str('ab'))),
        tag(0xfffe, 0xe0dd),
        le(0, 4),
      ),
      fragment(str('xy')),
      tag(0xfffe, 0xe0dd),
      le(0, 4),
    )
    // Before Rows/Columns, so misreading it would lose them.
    const f = dicom({
      photometric: cat(el(0x0028, 0x0004, 'CS', str('YBR_FULL_422')), un),
    })
    const idx = await indexDicomWsiOnThread([f])
    expect(idx.skipped).toEqual([])
    expect(await tileLabels(idx.slides[0] as SlideIndexSlide, [f])).toEqual([
      0, 1, 2, 3,
    ])
  })

  test('an SQ or UN sequence cut off by the end of the file is malformed', async () => {
    const pre = cat(new Uint8Array(128), str('DICM'))
    const open = cat(pre, el(0x0011, 0x1010, 'SQ', new Uint8Array(0), UNDEF))
    const inItem = cat(open, tag(0xfffe, 0xe000), le(UNDEF, 4))
    // UN is skipped as implicit VR: ends inside it, and inside its item.
    const un = cat(pre, el(0x0011, 0x1010, 'UN', new Uint8Array(0), UNDEF))
    const unItem = cat(un, tag(0xfffe, 0xe000), le(UNDEF, 4))
    const tooLong = cat(pre, el(0x0011, 0x1010, 'SQ', new Uint8Array(0), 1000))
    // Cut inside an item tag, an item length, a delimiter, a nested element.
    const cuts = [
      [0xfe, 0xff],
      [0xfe, 0xff, 0x00, 0xe0],
      [0xfe, 0xff, 0xdd, 0xe0],
    ]
      .map((bytes) => cat(open, new Uint8Array(bytes)))
      .concat(cat(inItem, new Uint8Array([0x11, 0x00])))
    for (const head of [open, inItem, tooLong, un, unItem, ...cuts])
      expect(await reasons(new File([head], 'h.dcm'))).toEqual(['malformed'])
    // A file that ends between elements has no Pixel Data: not truncated.
    const whole = cat(pre, el(0x0011, 0x1010, 'SQ', new Uint8Array(0), 0))
    expect(await reasons(new File([whole], 'h.dcm'))).toEqual(['not-tiled'])
  })

  test('a UN sequence cut off by the end of the file names the UN sequence', async () => {
    const pre = cat(new Uint8Array(128), str('DICM'))
    const un = cat(pre, el(0x0011, 0x1010, 'UN', new Uint8Array(0), UNDEF))
    // Ends before an item tag, then inside an undefined-length item.
    for (const head of [un, cat(un, tag(0xfffe, 0xe000), le(UNDEF, 4))]) {
      const idx = await indexDicomWsiOnThread([new File([head], 'h.dcm')])
      expect(idx.skipped[0]?.message).toBe('UN sequence runs past the file')
    }
  })

  test('tiny native Pixel Data at the end of the file is not truncated', async () => {
    const pre = cat(new Uint8Array(128), str('DICM'))
    const tiny = cat(pre, el(0x7fe0, 0x0010, 'OB', new Uint8Array(4)))
    expect(await reasons(new File([tiny], 'h.dcm'))).toEqual(['not-tiled'])
    // Encapsulated Pixel Data cut before its offset-table item is truncated.
    const cut = cat(pre, el(0x7fe0, 0x0010, 'OB', new Uint8Array(0), UNDEF))
    expect(await reasons(new File([cut], 'h.dcm'))).toEqual(['malformed'])
  })

  test('native frames read as grey samples locally and by hosted ranges, with padding only at the end', async () => {
    const file = dicom(
      {
        syntax: el(0x0002, 0x0010, 'UI', str('1.2.840.10008.1.2.1', '\0')),
        photometric: el(0x0028, 0x0004, 'CS', str('MONOCHROME2')),
        samples: el(0x0028, 0x0002, 'US', le(1, 2)),
        allocated: el(0x0028, 0x0100, 'US', le(8, 2)),
        frames: el(0x0028, 0x0008, 'IS', str('3')),
        rows: el(0x0028, 0x0010, 'US', le(1, 2)),
        columns: el(0x0028, 0x0011, 'US', le(3, 2)),
        totalColumns: el(0x0048, 0x0006, 'UL', le(9, 4)),
        totalRows: el(0x0048, 0x0007, 'UL', le(1, 4)),
      },
      el(
        0x7fe0,
        0x0010,
        'OB',
        new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 255, 0]),
      ),
    )
    const index = await indexDicomWsiOnThread([file])
    expect(index.skipped).toEqual([])
    const slide = index.slides[0]
    if (!slide) throw new Error('no native slide')
    const source = new DicomWsiSource(slide, [file])
    const level = source.manifest.levels[0]
    if (!level) throw new Error('no native level')
    expect(level.codec).toBe('raw-gray')
    expect(source.manifest.channelInfo).toEqual([
      { name: 'gray', active: true },
    ])
    const hosted = await manifestFromIndex(slide, [file], () => 'native.dcm')
    expect(hosted.levels[0]?.codec).toBe('raw-gray')
    let wire = 0
    source.bind({ addWireBytes: (n: number) => (wire += n) } as never)
    for (const [i, tile] of level.tiles.entries()) {
      if (!tile) throw new Error('missing native tile')
      const bytes = await source.fetchTileBytes(level, tile, '')
      const want = i === 2 ? [6, 7, 255] : [i * 3, i * 3 + 1, i * 3 + 2]
      expect([...bytes]).toEqual(want)
      const decoded = await NVSlide.tileDecoder('raw-gray')?.(bytes, {
        width: 3,
        height: 1,
        level,
      })
      expect(decoded).toMatchObject({
        samples: new Uint8Array(want),
        width: 3,
        height: 1,
        bitsStored: 8,
      })
      const range = hosted.levels[0]?.tiles[i]
      if (range?.offset === undefined || range.length === undefined)
        throw new Error('no native range')
      expect(range.fragments).toBeUndefined()
      expect([
        ...new Uint8Array(
          await file
            .slice(range.offset, range.offset + range.length)
            .arrayBuffer(),
        ),
      ]).toEqual([...bytes])
    }
    expect(wire).toBe(9)
    source.dispose()
    const tile = level.tiles[0]
    if (!tile) throw new Error('no tile')
    await expect(source.fetchTileBytes(level, tile, '')).rejects.toMatchObject({
      name: 'AbortError',
    })
  })

  test('12 stored bits in 16 allocated index as 16-bit grey samples, high bits masked', async () => {
    const file = dicom(
      {
        syntax: el(0x0002, 0x0010, 'UI', str('1.2.840.10008.1.2.1', '\0')),
        photometric: el(0x0028, 0x0004, 'CS', str('MONOCHROME2')),
        samples: el(0x0028, 0x0002, 'US', le(1, 2)),
        allocated: el(0x0028, 0x0100, 'US', le(16, 2)),
        stored: el(0x0028, 0x0101, 'US', le(12, 2)),
        frames: el(0x0028, 0x0008, 'IS', str('1')),
        rows: el(0x0028, 0x0010, 'US', le(1, 2)),
        columns: el(0x0028, 0x0011, 'US', le(2, 2)),
        totalColumns: el(0x0048, 0x0006, 'UL', le(2, 4)),
        totalRows: el(0x0048, 0x0007, 'UL', le(1, 4)),
      },
      el(0x7fe0, 0x0010, 'OW', new Uint8Array([0xff, 0xff, 0x01, 0x00])),
    )
    const index = await indexDicomWsiOnThread([file])
    expect(index.skipped).toEqual([])
    const slide = index.slides[0]
    if (!slide) throw new Error('no native slide')
    const source = new DicomWsiSource(slide, [file])
    const level = source.manifest.levels[0]
    const tile = level?.tiles[0]
    if (!level || !tile) throw new Error('no native tile')
    expect(level).toMatchObject({ codec: 'raw-gray', bitsStored: 12 })
    const bytes = await source.fetchTileBytes(level, tile, '')
    const decoded = await NVSlide.tileDecoder('raw-gray')?.(bytes, {
      width: 2,
      height: 1,
      level,
    })
    expect(decoded).toMatchObject({ samples: new Uint16Array([4095, 1]) })
    source.dispose()
  })

  test('native levels reject short data and unsupported sample layouts', async () => {
    const mono = {
      syntax: el(0x0002, 0x0010, 'UI', str('1.2.840.10008.1.2.1', '\0')),
      photometric: el(0x0028, 0x0004, 'CS', str('MONOCHROME2')),
      samples: el(0x0028, 0x0002, 'US', le(1, 2)),
      allocated: el(0x0028, 0x0100, 'US', le(8, 2)),
    }
    const pixels = new Uint8Array(4 * 16 * 16)
    for (const [data, length] of [
      [pixels.subarray(1), pixels.length - 1],
      [pixels, pixels.length + 2],
    ] as const)
      expect(
        await reasons(dicom(mono, el(0x7fe0, 0x0010, 'OB', data, length))),
      ).toEqual(['malformed'])
    const unsupported: Record<string, Uint8Array>[] = [
      { allocated: el(0x0028, 0x0100, 'US', le(32, 2)) },
      // 8 stored bits in 16: NVSlide would read the words as u8.
      {
        allocated: el(0x0028, 0x0100, 'US', le(16, 2)),
        stored: el(0x0028, 0x0101, 'US', le(8, 2)),
      },
      { signed: el(0x0028, 0x0103, 'US', le(1, 2)) },
      {
        samples: el(0x0028, 0x0002, 'US', le(3, 2)),
        photometric: el(0x0028, 0x0004, 'CS', str('RGB')),
        planar: el(0x0028, 0x0006, 'US', le(1, 2)),
      },
    ]
    for (const over of unsupported)
      expect(
        await reasons(
          dicom({ ...mono, ...over }, el(0x7fe0, 0x0010, 'OB', pixels)),
        ),
      ).toEqual(['uncompressed'])
    // Interleaved RGB without PlanarConfiguration (Type 1C, often omitted).
    const rgb = {
      ...mono,
      samples: el(0x0028, 0x0002, 'US', le(3, 2)),
      photometric: el(0x0028, 0x0004, 'CS', str('RGB')),
    }
    expect(
      await reasons(
        dicom(rgb, el(0x7fe0, 0x0010, 'OB', new Uint8Array(3 * pixels.length))),
      ),
    ).toEqual([])
  })

  test('a text value over 1 KiB is malformed, never decoded', async () => {
    const f = dicom({
      study: el(0x0020, 0x000d, 'UT', new Uint8Array(16 << 20).fill(0x31)),
    })
    expect((await indexDicomWsiOnThread([f])).skipped[0]?.message).toBe(
      '16777216-byte UT at byte 226',
    )
  })

  test('more than 4096 OpticalPathSequence items are malformed', async () => {
    const id = el(0x0048, 0x0106, 'SH', str('1'))
    const f = dicom({
      opticalPathSeq: sq(0x0048, 0x0105, Array(4097).fill(item(id))),
    })
    expect((await indexDicomWsiOnThread([f])).skipped[0]?.message).toBe(
      'over 4096 optical paths',
    )
  })

  test('a header of millions of elements indexes in bounded memory', () => {
    // In a fresh process, as peak RSS only grows. 16 MiB of header: junk
    // top-level elements, then one per-frame item repeating a ZOffset. Each
    // element took about 200 bytes of heap before (940 MB here, now 85).
    const script = `
      const { indexDicomWsiOnThread } = await import(${JSON.stringify(`${import.meta.dir}/dicomIndex.ts`)})
      const half = 8 << 20
      const b = new Uint8Array(2 * half + 1024)
      const v = new DataView(b.buffer)
      b.set([68, 73, 67, 77], 128)
      let o = 132
      const put = (bytes) => { b.set(bytes, o); o += bytes.length }
      const junk = [0x09, 0, 0, 0x10, 76, 79, 0, 0] // (0009,1000) LO, empty
      while (o < half) put(junk)
      put([0, 0x52, 0x30, 0x92, 83, 81, 0, 0, 255, 255, 255, 255, 254, 255, 0, 224, 255, 255, 255, 255])
      const z = [0x40, 0, 0x4a, 0x07, 68, 83, 2, 0, 49, 32] // (0040,074A) DS '1'
      while (o < 2 * half) put(z)
      put([254, 255, 13, 224, 0, 0, 0, 0, 254, 255, 221, 224, 0, 0, 0, 0])
      put([0xe0, 0x7f, 0x10, 0, 79, 66, 0, 0, 255, 255, 255, 255, 254, 255, 0, 224, 0, 0, 0, 0, 254, 255, 221, 224, 0, 0, 0, 0])
      const file = new File([b.subarray(0, o)], 'h.dcm')
      const r0 = process.resourceUsage().maxRSS
      const idx = await indexDicomWsiOnThread([file])
      // ru_maxrss is bytes on macOS, KiB on Linux: scale by what rss says.
      const unit = process.memoryUsage().rss / r0 > 100 ? 1024 : 1
      const mb = ((process.resourceUsage().maxRSS - r0) * unit) / 2 ** 20
      console.log(JSON.stringify({ reason: idx.skipped[0]?.reason, mb }))
    `
    const run = Bun.spawnSync([process.execPath, '-e', script])
    const { reason, mb } = JSON.parse(run.stdout.toString())
    expect(reason).toBe('not-tiled') // only the memory matters
    expect(mb).toBeLessThan(300)
  })

  test('a growing header is read in chunks of at most 4 MiB, each byte once', async () => {
    // 20 MiB of private OB elements before Pixel Data: the header grows to
    // 64 MiB-capped sizes in place, never re-reading or copying its prefix.
    const junk = el(0x0009, 0x1010, 'OB', new Uint8Array(1 << 16))
    const file = dicom({
      junk: cat(...Array.from({ length: 320 }, () => junk)),
    })
    const reads: number[] = []
    const idx = await indexDicomWsiOnThread(
      [file],
      undefined,
      async (f, offset, length) => {
        reads.push(length)
        return new Uint8Array(
          await f.slice(offset, offset + length).arrayBuffer(),
        )
      },
    )
    expect(idx.slides).toHaveLength(1)
    expect(Math.max(...reads)).toBeLessThanOrEqual(4 << 20)
    // Header bytes plus a few small frame-table and item reads.
    expect(reads.reduce((a, b) => a + b, 0)).toBeLessThan(file.size + (1 << 20))
  })

  test('records ImageOrientationSlide when stated as six numbers', async () => {
    const at = (v: string) =>
      dicom({ orientation: el(0x0048, 0x0102, 'DS', str(v)) })
    const [slide] = (await indexDicomWsiOnThread([at('0\\-1\\0\\-1\\0\\0')]))
      .slides
    expect(slide?.imageOrientationSlide).toEqual([0, -1, 0, -1, 0, 0])
    const [bad] = (await indexDicomWsiOnThread([at('1\\0')])).slides
    expect(bad?.imageOrientationSlide).toBeUndefined()
  })

  test('per-frame items past NumberOfFrames are refused as they come', async () => {
    const perFrame = sq(
      0x5200,
      0x9230,
      Array.from({ length: 5 }, () => item(el(0x0009, 0x1000, 'LO', str('x')))),
    )
    const idx = await indexDicomWsiOnThread([dicom({ perFrame })])
    expect(idx.skipped[0]?.message).toMatch(/past NumberOfFrames/)
  })

  test('a value claiming to run past the file is malformed, not a whole-file read', async () => {
    const lying = dicom({
      note: el(0x0009, 0x1010, 'UT', str('x'), 0xfffffff0),
    })
    const idx = await indexDicomWsiOnThread([lying])
    expect(idx.skipped[0]?.reason).toBe('malformed')
    expect(idx.skipped[0]?.message).toMatch(/runs past the file/)
  })

  test('an element header straddling the first 1 MiB read reads more', async () => {
    const pixelLength = pixelData([0, 1, 2, 3].map(payload)).length
    const pad = (n: number) => el(0x0009, 0x1010, 'OB', new Uint8Array(n))
    const next = el(0x0009, 0x1011, 'LO', str('x'))
    // Where the element after an empty pad starts.
    const head = dicom({ pad: pad(0), next }).size - pixelLength - next.length
    // The next header starts 1..7 bytes before the 1 MiB mark: its tag, VR or
    // length runs past the first read.
    for (let k = 1; k < 8; k++) {
      const file = dicom({ pad: pad((1 << 20) - k - head), next })
      const idx = await indexDicomWsiOnThread([file])
      expect(idx.skipped).toEqual([])
      expect(
        await tileLabels(idx.slides[0] as SlideIndexSlide, [file]),
      ).toEqual([0, 1, 2, 3])
    }
  })

  test('Pixel Data that is not OB/OW, or lacks its offset-table item, is malformed', async () => {
    const pixel = pixelData([0, 1, 2, 3].map(payload))
    const ow = pixel.slice()
    ow.set(new TextEncoder().encode('UN'), 4)
    expect(await reasons(dicom({}, ow))).toEqual(['malformed'])
    const noItem = pixel.slice()
    noItem[12] = 0 // the Basic Offset Table item tag
    expect(await reasons(dicom({}, noItem))).toEqual(['malformed'])
  })

  test('an offset table that is not increasing or misses an item falls back to walking the items', async () => {
    const step = 8 + 6 // one fragment: item header + payload
    const shuffled = dicom(
      {},
      pixelData([0, 1, 2, 3].map(payload), [step, 0, 3 * step, 2 * step]),
    )
    const idx = await indexDicomWsiOnThread([shuffled])
    expect(idx.skipped).toEqual([])
    expect(
      await tileLabels(idx.slides[0] as SlideIndexSlide, [shuffled]),
    ).toEqual([0, 1, 2, 3])
    const pastEnd = dicom(
      {},
      pixelData([0, 1, 2, 3].map(payload), [0, step, 2 * step, 1e9]),
    )
    // The last entry 2 bytes short of its item.
    const misses = dicom(
      {},
      pixelData([0, 1, 2, 3].map(payload), [0, step, 2 * step, 3 * step + 2]),
    )
    for (const f of [pastEnd, misses]) {
      const idx2 = await indexDicomWsiOnThread([f])
      expect([...(idx2.slides[0]?.levels[0]?.frames.length ?? [])]).toEqual([
        6, 6, 6, 6,
      ])
      expect(await tileLabels(idx2.slides[0] as SlideIndexSlide, [f])).toEqual([
        0, 1, 2, 3,
      ])
    }
  })

  test('per-frame positions that are not a tile origin are errors, never tile 0,0', async () => {
    const pos = (column: number, row: number) =>
      item(
        sq(0x0048, 0x021a, [
          item(
            el(0x0048, 0x021e, 'SL', le(column >>> 0, 4)),
            el(0x0048, 0x021f, 'SL', le(row >>> 0, 4)),
          ),
        ]),
      )
    // Frames 0 and 1 are not tile origins (column 9 of 16-px tiles; column 0,
    // as positions are 1-based); truncating them would claim tile 0,0 first.
    // Frame 2 is the real top-left tile; frame 3 the bottom right.
    const sparseWith = (lab?: number[]) =>
      dicom({
        org: el(0x0020, 0x9311, 'CS', str('TILED_SPARSE')),
        ...(lab && {
          absentLab: el(0x0048, 0x0015, 'US', cat(...lab.map((v) => le(v, 2)))),
        }),
        perFrame: sq(0x5200, 0x9230, [
          pos(9, 1),
          pos(0, 1),
          pos(1, 1),
          pos(17, 17),
        ]),
      })
    const sparse = sparseWith()
    const idx = await indexDicomWsiOnThread([sparse])
    const slide = idx.slides[0] as SlideIndexSlide
    expect(slide.levels[0]?.duplicates).toBe(2)
    expect(await tileLabels(slide, [sparse])).toEqual([2, -1, -1, 3])
    // RecommendedAbsentPixelCIELabValue colours the holes (white here); the
    // tag is VM 3, so a fourth component makes it invalid, not white.
    const { indexDicomWsi: indexViaEntry } = await import('./dicom')
    const background = async (f: File) => {
      const sl = (await indexViaEntry([f])).slides[0] as SlideIndexSlide
      return new DicomWsiSource(sl, [f]).manifest.backgroundColor
    }
    expect(await background(sparse)).toBeUndefined()
    expect(await background(sparseWith([0xffff, 0x8080, 0x8080]))).toEqual([
      1, 1, 1, 1,
    ])
    expect(
      await background(sparseWith([0xffff, 0x8080, 0x8080, 1])),
    ).toBeUndefined()
  })
  // Per-frame z for a sparse level of 1-px tiles on a 2048 x 2048 grid.
  const planes = (zs: string[]) =>
    dicom(
      {
        org: el(0x0020, 0x9311, 'CS', str('TILED_SPARSE')),
        frames: el(0x0028, 0x0008, 'IS', str(String(zs.length))),
        rows: el(0x0028, 0x0010, 'US', le(1, 2)),
        columns: el(0x0028, 0x0011, 'US', le(1, 2)),
        totalColumns: el(0x0048, 0x0006, 'UL', le(2048, 4)),
        totalRows: el(0x0048, 0x0007, 'UL', le(2048, 4)),
        perFrame: sq(
          0x5200,
          0x9230,
          zs.map((z) =>
            item(
              sq(0x0048, 0x021a, [
                item(
                  el(0x0048, 0x021e, 'SL', le(1, 4)),
                  el(0x0048, 0x021f, 'SL', le(1, 4)),
                  el(0x0040, 0x074a, 'DS', str(z)),
                ),
              ]),
            ),
          ),
        ),
      },
      pixelData(zs.map((_, k) => payload(k & 255))),
    )

  test('thousands of focal planes are refused, not made into slides', async () => {
    const idx = await indexDicomWsiOnThread([
      planes(Array.from({ length: 5000 }, (_, k) => String(k))),
    ])
    expect(idx.slides).toEqual([])
    expect(idx.skipped.map((s) => s.reason)).toEqual(['malformed'])
  })

  test('a non-finite focal plane is malformed', async () => {
    expect(await reasons(planes(['abc']))).toEqual(['malformed'])
  })

  test('TILED_FULL with per-frame metadata but no positions keeps its implicit order', async () => {
    // Frame Content (0020,9111) > Frame Acquisition Number (0020,9156) only.
    const content = (k: number) =>
      item(sq(0x0020, 0x9111, [item(el(0x0020, 0x9156, 'US', le(k, 2)))]))
    const f = dicom({ perFrame: sq(0x5200, 0x9230, [0, 1, 2, 3].map(content)) })
    const idx = await indexDicomWsiOnThread([f])
    expect(idx.skipped).toEqual([])
    const slide = idx.slides[0] as SlideIndexSlide
    expect(slide.levels[0]?.duplicates).toBe(0)
    expect(await tileLabels(slide, [f])).toEqual([0, 1, 2, 3])
  })
  test('a level stating ZOffset and one that does not form one slide', async () => {
    const l0 = dicom({
      sop: el(0x0008, 0x0018, 'UI', str('1.2.9.10', '\0')),
      shared: sq(0x5200, 0x9229, [item(zSeq('1.5'))]),
    })
    const l1 = dicom(
      {
        sop: el(0x0008, 0x0018, 'UI', str('1.2.9.11', '\0')),
        frames: el(0x0028, 0x0008, 'IS', str('1')),
        totalColumns: el(0x0048, 0x0006, 'UL', le(16, 4)),
        totalRows: el(0x0048, 0x0007, 'UL', le(16, 4)),
      },
      pixelData([payload(9)]),
    )
    const idx = await indexDicomWsiOnThread([l0, l1])
    expect(idx.skipped).toEqual([])
    expect(idx.slides.map((s) => s.levels.length)).toEqual([2])
  })

  test('ZOffset on only some frames, or repeated in one, is malformed', async () => {
    const zItem = (z?: string) =>
      item(
        z === undefined
          ? sq(0x0020, 0x9111, [item(el(0x0020, 0x9156, 'US', le(1, 2)))])
          : sq(0x0048, 0x021a, [item(el(0x0040, 0x074a, 'DS', str(z)))]),
      )
    const f = dicom({
      perFrame: sq(0x5200, 0x9230, [zItem('1'), zItem('2'), zItem(), zItem()]),
    })
    expect(await reasons(f)).toEqual(['malformed'])
    // A frame repeating ZOffset does not count as two frames.
    const z55 = item(zSeq('5', '5'))
    const twice = dicom({
      perFrame: sq(0x5200, 0x9230, [z55, z55, zItem(), zItem()]),
    })
    expect(await reasons(twice)).toEqual(['malformed'])
  })
  test('a concatenation split across focal planes keeps every plane', async () => {
    // 2 tiles per plane, 3 planes: part 1 holds frames 0-3, part 2 frames 4-5.
    const part = (n: number, offset: number, frames: number[]) =>
      dicom(
        {
          sop: el(0x0008, 0x0018, 'UI', str(`1.2.9.2${n}`, '\0')),
          frames: el(0x0028, 0x0008, 'IS', str(String(frames.length))),
          totalColumns: el(0x0048, 0x0006, 'UL', le(32, 4)),
          totalRows: el(0x0048, 0x0007, 'UL', le(16, 4)),
          concatNumber: el(0x0020, 0x9162, 'US', le(n, 2)),
          concatOffset: el(0x0020, 0x9228, 'UL', le(offset, 4)),
          focalPlanes: el(0x0048, 0x0303, 'UL', le(3, 4)),
        },
        pixelData(frames.map(payload)),
      )
    const idx = await indexDicomWsiOnThread([
      part(1, 0, [0, 1, 2, 3]),
      part(2, 4, [4, 5]),
    ])
    expect(idx.skipped).toEqual([])
    expect(
      idx.slides.map((s) => [s.focalPlane, s.levels[0]?.duplicates]),
    ).toEqual([
      [0, 0],
      [1, 0],
      [2, 0],
    ])
  })
  // Planes rank across the joined slide, also when each level has its own frame of reference.
  test.each([
    false,
    true,
  ])('a lower level holding only some planes joins the planes it holds (own frame of reference: %p)', async (ownFrame) => {
    // Level 0: 2 x 1 tiles at 0 and 2 µm; level 1: one tile at 2 µm only.
    // FrameOfReferenceUID (0020,0052) goes right after the series, in tag order.
    const frameOf = (uid: string) => ({
      series: cat(
        el(0x0020, 0x000e, 'UI', str('1.2.9.3', '\0')),
        ownFrame ? el(0x0020, 0x0052, 'UI', str(uid, '\0')) : new Uint8Array(),
      ),
    })
    const l0 = dicom({
      ...frameOf('1.2.9.50'),
      sop: el(0x0008, 0x0018, 'UI', str('1.2.9.40', '\0')),
      totalRows: el(0x0048, 0x0007, 'UL', le(16, 4)),
      focalPlanes: el(0x0048, 0x0303, 'UL', le(2, 4)),
      perFrame: sq(
        0x5200,
        0x9230,
        ['0', '0', '2', '2'].map((z) => item(zSeq(z))),
      ),
    })
    const l1 = dicom(
      {
        sop: el(0x0008, 0x0018, 'UI', str('1.2.9.41', '\0')),
        ...frameOf('1.2.9.51'),
        frames: el(0x0028, 0x0008, 'IS', str('1')),
        totalColumns: el(0x0048, 0x0006, 'UL', le(16, 4)),
        totalRows: el(0x0048, 0x0007, 'UL', le(16, 4)),
        perFrame: sq(0x5200, 0x9230, [item(zSeq('2'))]),
      },
      pixelData([payload(9)]),
    )
    const idx = await indexDicomWsiOnThread([l0, l1])
    expect(idx.skipped).toEqual([])
    expect(planesOf(idx)).toEqual([
      [0, [[32, 2, 0]]],
      [
        1,
        [
          [32, 2, 0],
          [16, 1, 0],
        ],
      ],
    ])
  })

  test('one plane per file, stated once per file, stays two slides', async () => {
    const plane = (uid: string, z: string) =>
      dicom({
        sop: el(0x0008, 0x0018, 'UI', str(uid, '\0')),
        shared: sq(0x5200, 0x9229, [item(zSeq(z))]),
      })
    expect(
      planesOf(
        await indexDicomWsiOnThread([
          plane('1.2.9.50', '1'),
          plane('1.2.9.51', '2'),
        ]),
      ),
    ).toEqual([
      [0, [[32, 4, 0]]],
      [1, [[32, 4, 0]]],
    ])
  })

  test('one shared ZOffset does not collapse several implicit planes', async () => {
    const f = dicom({
      totalRows: el(0x0048, 0x0007, 'UL', le(16, 4)),
      focalPlanes: el(0x0048, 0x0303, 'UL', le(2, 4)),
      shared: sq(0x5200, 0x9229, [item(zSeq('5'))]),
    })
    expect(planesOf(await indexDicomWsiOnThread([f]))).toEqual([
      [0, [[32, 2, 0]]],
      [1, [[32, 2, 0]]],
    ])
  })
  test('many files each naming a full-size plane index without grid-sized maps', async () => {
    // 2048 x 2048 one-pixel tiles (4M) per file: a map is built only on open.
    const plane = (k: number) =>
      dicom(
        {
          sop: el(0x0008, 0x0018, 'UI', str(`1.2.9.9${k}`, '\0')),
          org: el(0x0020, 0x9311, 'CS', str('TILED_SPARSE')),
          frames: el(0x0028, 0x0008, 'IS', str('1')),
          rows: el(0x0028, 0x0010, 'US', le(1, 2)),
          columns: el(0x0028, 0x0011, 'US', le(1, 2)),
          totalColumns: el(0x0048, 0x0006, 'UL', le(2048, 4)),
          totalRows: el(0x0048, 0x0007, 'UL', le(2048, 4)),
          shared: sq(0x5200, 0x9229, [item(zSeq(String(k)))]),
          perFrame: sq(0x5200, 0x9230, [
            item(
              sq(0x0048, 0x021a, [
                item(
                  el(0x0048, 0x021e, 'SL', le(1, 4)),
                  el(0x0048, 0x021f, 'SL', le(1, 4)),
                ),
              ]),
            ),
          ]),
        },
        pixelData([payload(k)]),
      )
    const idx = await indexDicomWsiOnThread(
      Array.from({ length: 20 }, (_, k) => plane(k)),
    )
    expect(idx.skipped).toEqual([])
    expect(idx.slides.map((s) => s.levels[0]?.holes)).toEqual(
      Array(20).fill(2048 * 2048 - 1),
    )
    const map = tileMap(idx.slides[19]?.levels[0] as SlideIndexLevel)
    expect([map.length, map[0]]).toEqual([2048 * 2048, 0])
  })

  test('levels stating nearly equal ZOffsets share a plane', async () => {
    const level = (uid: string, z: string, frames = 4, size = 32) =>
      dicom(
        {
          sop: el(0x0008, 0x0018, 'UI', str(uid, '\0')),
          frames: el(0x0028, 0x0008, 'IS', str(String(frames))),
          totalColumns: el(0x0048, 0x0006, 'UL', le(size, 4)),
          totalRows: el(0x0048, 0x0007, 'UL', le(size, 4)),
          shared: sq(0x5200, 0x9229, [item(zSeq(z))]),
        },
        pixelData(Array.from({ length: frames }, (_, k) => payload(k))),
      )
    const idx = await indexDicomWsiOnThread([
      level('1.2.9.95', '0.5'),
      level('1.2.9.96', '0.5000001', 1, 16),
    ])
    expect(planesOf(idx)).toEqual([
      [
        0,
        [
          [32, 4, 0],
          [16, 1, 0],
        ],
      ],
    ])
  })
  test('a file naming thousands of optical paths is refused quickly', async () => {
    const N = 5000
    const frame = (k: number) =>
      item(
        sq(0x0048, 0x0207, [item(el(0x0048, 0x0106, 'SH', str(`p${k}`)))]),
        sq(0x0048, 0x021a, [
          item(
            el(0x0048, 0x021e, 'SL', le(1, 4)),
            el(0x0048, 0x021f, 'SL', le(1, 4)),
          ),
        ]),
      )
    const f = dicom(
      {
        org: el(0x0020, 0x9311, 'CS', str('TILED_SPARSE')),
        frames: el(0x0028, 0x0008, 'IS', str(String(N))),
        perFrame: sq(
          0x5200,
          0x9230,
          Array.from({ length: N }, (_, k) => frame(k)),
        ),
      },
      pixelData(Array.from({ length: N }, (_, k) => payload(k & 255))),
    )
    expect(
      (await indexDicomWsiOnThread([f])).skipped.map((k) => k.message),
    ).toEqual(['over 4096 (optical path, focal plane) pairs'])
  })
  test('TILED_FULL frames past tiles x planes x paths are malformed, quickly', async () => {
    const f = dicom(
      {
        frames: el(0x0028, 0x0008, 'IS', str('1')),
        totalColumns: el(0x0048, 0x0006, 'UL', le(16, 4)),
        totalRows: el(0x0048, 0x0007, 'UL', le(16, 4)),
        concatOffset: el(0x0020, 0x9228, 'UL', le(100_000_000, 4)),
      },
      pixelData([payload(0)]),
    )
    expect(await reasons(f)).toEqual(['malformed'])
  })

  test('near-equal levels past twice the grid cap are dropped from the slide', async () => {
    // One-pixel tiles: each level is about 4M tiles, so two fit under 2 x 2^22.
    const level = (k: number) => {
      const size = 2048 - k
      return dicom(
        {
          sop: el(0x0008, 0x0018, 'UI', str(`1.2.9.7${k}`, '\0')),
          org: el(0x0020, 0x9311, 'CS', str('TILED_SPARSE')),
          frames: el(0x0028, 0x0008, 'IS', str('1')),
          rows: el(0x0028, 0x0010, 'US', le(1, 2)),
          columns: el(0x0028, 0x0011, 'US', le(1, 2)),
          totalColumns: el(0x0048, 0x0006, 'UL', le(size, 4)),
          totalRows: el(0x0048, 0x0007, 'UL', le(size, 4)),
          perFrame: sq(0x5200, 0x9230, [
            item(
              sq(0x0048, 0x021a, [
                item(
                  el(0x0048, 0x021e, 'SL', le(1, 4)),
                  el(0x0048, 0x021f, 'SL', le(1, 4)),
                ),
              ]),
            ),
          ]),
        },
        pixelData([payload(k)]),
      )
    }
    const files = Array.from(
      { length: 20 },
      (_, k) => new File([level(k)], `L${k}.dcm`, { lastModified: 1 }),
    )
    const idx = await indexDicomWsiOnThread(files)
    expect(idx.slides.map((s) => s.levels.map((l) => l.width))).toEqual([
      [2048, 2047],
    ])
    expect(idx.skipped.map((k) => k.file)).toEqual(
      files.slice(2).map((f) => f.name),
    )
    // Dropped files are not the slide's, so opening needs only the kept two.
    expect(idx.slides[0]?.instances.map((i) => i.file)).toEqual([
      'L0.dcm',
      'L1.dcm',
    ])
  })
  test('no organization type with per-frame positions is placed by them, not implicitly', async () => {
    // 2 focal planes x 4 tiles, positions and ZOffset per frame, no counts.
    const at = (c: number, r: number, z: string) =>
      item(
        sq(0x0048, 0x021a, [
          item(
            el(0x0048, 0x021e, 'SL', le(c, 4)),
            el(0x0048, 0x021f, 'SL', le(r, 4)),
            el(0x0040, 0x074a, 'DS', str(z)),
          ),
        ]),
      )
    const grid = [
      [1, 1],
      [17, 1],
      [1, 17],
      [17, 17],
    ] as const
    const f = dicom(
      {
        org: null,
        frames: el(0x0028, 0x0008, 'IS', str('8')),
        perFrame: sq(0x5200, 0x9230, [
          ...grid.map(([c, r]) => at(c, r, '0')),
          ...grid.map(([c, r]) => at(c, r, '2')),
        ]),
      },
      pixelData(Array.from({ length: 8 }, (_, k) => payload(k))),
    )
    const idx = await indexDicomWsiOnThread([f])
    expect(idx.skipped).toEqual([])
    expect(idx.slides.map((s) => [s.opticalPath, s.focalPlane])).toEqual([
      ['0', 0],
      ['0', 1],
    ])
    expect(planesOf(idx)).toEqual([
      [0, [[32, 4, 0]]],
      [1, [[32, 4, 0]]],
    ])
  })

  test('a full grid with a duplicated position is sparse, so it opens, first frame winning', async () => {
    const at = (c: number, r: number) =>
      item(
        sq(0x0048, 0x021a, [
          item(
            el(0x0048, 0x021e, 'SL', le(c, 4)),
            el(0x0048, 0x021f, 'SL', le(r, 4)),
          ),
        ]),
      )
    const f = dicom(
      {
        org: null,
        frames: el(0x0028, 0x0008, 'IS', str('5')),
        perFrame: sq(0x5200, 0x9230, [
          at(1, 1),
          at(17, 1),
          at(1, 17),
          at(17, 17),
          at(1, 1),
        ]),
      },
      pixelData(Array.from({ length: 5 }, (_, k) => payload(k))),
    )
    const slide = (await indexDicomWsiOnThread([f]))
      .slides[0] as SlideIndexSlide
    const l0 = slide.levels[0]
    expect([l0?.holes, l0?.duplicates, l0?.sparse]).toEqual([0, 1, true])
    // What NVSlide's assertSingleSlidePlane passes: 5 frames on 4 tiles are not a dense grid.
    expect(new DicomWsiSource(slide, [f]).manifest.levels[0]).toMatchObject({
      sparse: true,
      opticalPaths: 1,
      focalPlanes: 1,
    })
    expect(await tileLabels(slide, [f])).toEqual([0, 1, 2, 3])
  })

  test('no ImageType: a stated multi-tile matrix is a level, a single-tile macro is not', async () => {
    const volume = await indexDicomWsiOnThread([dicom({ imageType: null })])
    expect(volume.slides.map((s) => s.levels.map((l) => l.width))).toEqual([
      [32],
    ])
    const one = { frames: el(0x0028, 0x0008, 'IS', str('1')) }
    const macro = (over: Record<string, Uint8Array | null>) =>
      dicom({ imageType: null, ...one, ...over }, pixelData([payload(0)]))
    for (const f of [
      macro({
        totalColumns: el(0x0048, 0x0006, 'UL', le(16, 4)),
        totalRows: el(0x0048, 0x0007, 'UL', le(16, 4)),
      }),
      macro({ totalColumns: null, totalRows: null }),
    ])
      expect((await indexDicomWsiOnThread([f])).slides).toEqual([])
    // A stated type without VOLUME stays out, whatever its geometry.
    const label = dicom({
      imageType: el(
        0x0008,
        0x0008,
        'CS',
        str('ORIGINAL\\PRIMARY\\LABEL\\NONE'),
      ),
    })
    expect((await indexDicomWsiOnThread([label])).slides).toEqual([])
  })

  test('a TILED_SPARSE file with an empty NumberOfOpticalPaths still indexes', async () => {
    const pos = (c: number, r: number) =>
      item(
        sq(0x0048, 0x021a, [
          item(
            el(0x0048, 0x021e, 'SL', le(c, 4)),
            el(0x0048, 0x021f, 'SL', le(r, 4)),
          ),
        ]),
      )
    const f = dicom({
      org: el(0x0020, 0x9311, 'CS', str('TILED_SPARSE')),
      opticalPaths: el(0x0048, 0x0302, 'UL', new Uint8Array(0)),
      perFrame: sq(0x5200, 0x9230, [
        pos(1, 1),
        pos(17, 1),
        pos(1, 17),
        pos(17, 17),
      ]),
    })
    const idx = await indexDicomWsiOnThread([f])
    expect(idx.skipped).toEqual([])
    expect(idx.slides).toHaveLength(1)
  })
})
