import { base64ToBytes } from '@/documentJson'
import { decompressToArrayBuffer } from './NVGz'
import { PINGZ_WASM } from './pingzWasm'

/** The exports of `wasm/pz_wasm.c` in pingz, which documents them. */
export interface Inflater {
  memory: WebAssembly.Memory
  pz_input(): number
  pz_output(): number
  pz_buffer_size(): number
  pz_used(): number
  pz_bits(): number
  pz_window_buffer(): number
  pz_window(): number
  pz_start(bits: number, lastByte: number, windowLength: number): number
  pz_inflate(length: number, room: number): number
}

let compiled: Promise<WebAssembly.Module> | undefined

const compile = async () =>
  WebAssembly.compile(await decompressToArrayBuffer(base64ToBytes(PINGZ_WASM)))

/** A decompressor that, unlike `DecompressionStream`, can start between any
 * two deflate blocks. */
export async function createInflater(): Promise<Inflater> {
  compiled ??= compile()
  const { exports } = await WebAssembly.instantiate(await compiled)
  ;(exports._initialize as () => void)()
  return exports as unknown as Inflater
}
