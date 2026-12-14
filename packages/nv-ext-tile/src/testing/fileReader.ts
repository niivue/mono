// Bun has no FileReader; geotiff-rs's fromBlob reads a File through one.
class BlobReader {
  result: ArrayBuffer | null = null
  onload: (() => void) | null = null
  onerror: ((e: unknown) => void) | null = null
  onabort: (() => void) | null = null
  readAsArrayBuffer(blob: Blob): void {
    blob.arrayBuffer().then((b) => {
      this.result = b
      this.onload?.()
    }, this.onerror)
  }
  abort(): void {}
}
;(globalThis as { FileReader?: unknown }).FileReader ??= BlobReader
