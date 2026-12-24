/** Zip builder for the test suites; nothing in the library imports it. */

// A stored (uncompressed) zip: local file headers then an end-of-directory record.
export function storedZip(files: Record<string, Uint8Array>): ArrayBuffer {
  const parts: Uint8Array[] = []
  for (const [name, data] of Object.entries(files)) {
    const nameBytes = new TextEncoder().encode(name)
    const head = new DataView(new ArrayBuffer(30))
    head.setUint32(0, 0x04034b50, true)
    head.setUint32(18, data.byteLength, true) // compressed size
    head.setUint32(22, data.byteLength, true) // uncompressed size
    head.setUint16(26, nameBytes.byteLength, true)
    parts.push(new Uint8Array(head.buffer), nameBytes, data)
  }
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true)
  parts.push(new Uint8Array(end.buffer))
  const out = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.byteLength
  }
  return out.buffer
}
