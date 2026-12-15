import { expect, test } from 'bun:test'
import { applyDrawUndo, encodeDrawUndo } from './undoBricks'

// Noisy labels pack worse than raw (a 1-byte literal per equal pair), which
// once overflowed the encoder's scratch buffer and truncated the brick.
test('noisy labels survive encode and restore', () => {
  const dims = [33, 32, 32] as const // one full 32³ brick, one partial
  // 1,2,2 repeating: 4 bytes per 3 voxels.
  const bitmap = Uint8Array.from({ length: 33 * 32 * 32 }, (_, i) =>
    i % 3 ? 2 : 1,
  )
  const entry = encodeDrawUndo(bitmap, dims, null, 'all')
  const restored = new Uint8Array(bitmap.length)
  applyDrawUndo(entry, restored, dims, null, 'all', false)
  expect(restored).toEqual(bitmap)
})
