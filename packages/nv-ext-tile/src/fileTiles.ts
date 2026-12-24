import type {
  NVSlideLevelManifest,
  NVSlideManifest,
  NVSlideTileManifest,
  SlideSourceHost,
  SlideTileSource,
} from '@niivue/niivue'
import { settleBy } from '@niivue/niivue'
import { anySignal } from './rangeFetch'

/** A local file's path in the folder it was picked or dropped with. */
export const filePath = (file: File) => file.webkitRelativePath || file.name

/** The folder (with its trailing slash) of a `.mrxs` slide, or of its `Slidedat.ini`. */
export const mrxsFolder = (file: File) =>
  /\.mrxs$/i.test(file.name)
    ? filePath(file).replace(/\.mrxs$/i, '/')
    : filePath(file).slice(0, -file.name.length)

export async function readFile(file: File, from: number, length: number) {
  const buffer =
    from >= 0 &&
    from + length <= file.size &&
    (await file.slice(from, from + length).arrayBuffer())
  if (!buffer || buffer.byteLength !== length)
    throw new Error(`${file.name} is cut short`)
  return new DataView(buffer)
}

/** Encoded tiles at an offset in local files: `files` by the tile's `fileUrl`. */
export class FileTileSource implements SlideTileSource {
  protected host: SlideSourceHost | null = null
  protected readonly closed = new AbortController()

  constructor(
    readonly manifest: NVSlideManifest,
    private readonly files: ReadonlyMap<string | undefined, File>,
  ) {}

  bind(host: SlideSourceHost): void {
    this.host = host
  }

  async fetchTileBytes(
    _level: NVSlideLevelManifest,
    { offset = 0, length = 0, fileUrl }: NVSlideTileManifest,
    _label: string,
    signal?: AbortSignal,
  ): Promise<Uint8Array> {
    const file = this.files.get(fileUrl)
    if (!file) throw new Error(`${fileUrl} is missing: open the whole folder`)
    const view = await settleBy(
      anySignal(signal, this.closed.signal),
      readFile(file, offset, length),
    )
    this.host?.addWireBytes(length)
    return new Uint8Array(view.buffer)
  }

  dispose(): void {
    this.closed.abort()
  }
}
