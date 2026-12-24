export interface JxrImage {
  data: Uint8Array<ArrayBuffer>
  width: number
  height: number
  /** 1 (gray) or 3 (BGR). */
  channels: number
  bits: 8 | 16
}

/** See jxr/src/lib.rs. */
interface Exports {
  memory: WebAssembly.Memory
  alloc(size: number): number
  dealloc(at: number, size: number): void
  decode(
    at: number,
    size: number,
    width: number,
    height: number,
    channels: number,
    bits: number,
  ): number
}

let instance: Promise<WebAssembly.Instance> | undefined

export async function decodeWith(
  module: WebAssembly.Module,
  { data, width, height, channels, bits }: JxrImage,
): Promise<Uint8Array<ArrayBuffer>> {
  instance ??= WebAssembly.instantiate(module)
  try {
    const wasm = (await instance).exports as unknown as Exports
    const from = wasm.alloc(data.length)
    new Uint8Array(wasm.memory.buffer).set(data, from)
    const at = wasm.decode(from, data.length, width, height, channels, bits)
    wasm.dealloc(from, data.length)
    if (!at) throw new Error('damaged JPEG XR pixels')
    const size = (width * height * channels * bits) / 8
    const pixels = new Uint8Array(wasm.memory.buffer, at, size).slice()
    wasm.dealloc(at, size)
    return pixels
  } catch (error) {
    instance = undefined // a trap leaves it unusable
    throw error
  }
}
