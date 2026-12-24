import { decodeWith, type JxrImage } from './jxrDecode'

self.onmessage = async ({
  data: { _wbId, module, image },
}: MessageEvent<{
  _wbId: number
  module: WebAssembly.Module
  image: JxrImage
}>) => {
  try {
    const pixels = await decodeWith(module, image)
    self.postMessage({ _wbId, pixels }, { transfer: [pixels.buffer] })
  } catch (error) {
    // Not `_wbError`: a rejection means that the worker itself failed.
    self.postMessage({ _wbId, damaged: (error as Error).message })
  }
}
