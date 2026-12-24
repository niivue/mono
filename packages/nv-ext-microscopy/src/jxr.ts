import { NVWorker } from '@niivue/niivue'
import { decodeWith, type JxrImage } from './jxrDecode'

async function compile() {
  const { JXR_WASM } = await import('./jxrWasm')
  const gzipped = Uint8Array.from(atob(JXR_WASM), (c) => c.charCodeAt(0))
  const wasm = new Blob([gzipped])
    .stream()
    .pipeThrough(new DecompressionStream('gzip'))
  return WebAssembly.compile(await new Response(wasm).arrayBuffer())
}

async function startWorkers() {
  const { default: JxrWorker } = await import('./jxr.worker?worker&inline')
  // A slide's view needs several tiles at once, each about 50 ms of work.
  const count = Math.min(4, Math.ceil((navigator.hardwareConcurrency || 2) / 2))
  return Array.from(
    { length: count },
    () => new NVWorker(() => new JxrWorker()),
  )
}

let compiled: Promise<WebAssembly.Module> | undefined
let workers: Promise<NVWorker[]> | undefined
let hasWorkers = typeof window !== 'undefined' && typeof Worker !== 'undefined'
let next = 0
let active = 0
let idle: ReturnType<typeof setTimeout> | undefined

async function decodeInWorker(module: WebAssembly.Module, image: JxrImage) {
  workers ??= startWorkers()
  const pool = await workers
  clearTimeout(idle)
  active++
  try {
    return await pool[next++ % pool.length].execute<{
      pixels?: Uint8Array<ArrayBuffer>
      damaged?: string
    }>({ module, image })
  } finally {
    // Each worker holds some 35 MB; the next decode starts it again.
    if (!--active)
      idle = setTimeout(() => {
        for (const worker of pool) worker.terminate()
      }, 10_000)
  }
}

/** The pixels of a JPEG XR image, which must be what `image` says. */
export async function decodeJxr(
  image: JxrImage,
): Promise<Uint8Array<ArrayBuffer>> {
  // A failed download must not stay failed.
  compiled ??= compile().catch((error) => {
    compiled = undefined
    throw error
  })
  const module = await compiled
  if (hasWorkers) {
    const result = await decodeInWorker(module, image).catch(() => undefined)
    if (result?.pixels) return result.pixels
    if (result) throw new Error(result.damaged)
    // A page's security policy can block workers, which then never answer.
    hasWorkers = false
  }
  return decodeWith(module, image)
}
