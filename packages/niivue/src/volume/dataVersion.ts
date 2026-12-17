// Change detection for voxel values edited in place.
//
// The GPU and CPU caches built from a volume's `img` (orient textures, the
// per-volume texture cache, modulation weights, the extension RAS copy, legend
// centroids, the graph layout) key on the buffer's identity, which an in-place
// edit keeps. They also compare `_dataVersion`, so bumping it is the one signal
// that the values changed. Both ways of reporting an edit end here:
// `updateVolumeData` calls markVolumeDataChanged directly, and every GPU update
// (`updateGLVolume`, `setVolume`, ...) first converts `isDirty` flags with
// commitDirtyVolumes.

import { log } from '@/logger'
import type { NVImage } from '@/NVTypes'

/**
 * Record that `vol.img` holds new values: bump `_dataVersion` so every cache
 * re-reads it, and clear `isDirty`, which this bump has now taken care of.
 */
export function markVolumeDataChanged(vol: NVImage): void {
  vol._dataVersion = (vol._dataVersion ?? 0) + 1
  vol.isDirty = false
}

let _warnedChunkSource = false

/**
 * Turn each volume's `isDirty` flag into a data-version bump and clear the
 * flag. Runs synchronously when a GPU update is requested, before any await, so
 * a flag set during an in-flight upload is not lost: it bumps the version again
 * and the queued follow-up uploads it. Returns the volumes that were dirty, so a
 * scoped update can add them to its rebuild.
 *
 * A volume streamed from a `chunkSource` reads its bricks from that source, not
 * from `img`, so an edit has nothing to re-upload; a bump would only evict and
 * re-stream every brick. Its flag is cleared without a bump (warned once).
 */
export function commitDirtyVolumes(volumes: readonly NVImage[]): NVImage[] {
  const dirty: NVImage[] = []
  for (const vol of volumes) {
    if (!vol.isDirty) continue
    if (vol.chunkSource) {
      vol.isDirty = false
      if (!_warnedChunkSource) {
        _warnedChunkSource = true
        log.warn(
          'isDirty is ignored for volumes streamed from a chunkSource: their bricks come from the source, not img',
        )
      }
      continue
    }
    vol._edited = true // a copy embeds it
    markVolumeDataChanged(vol)
    dirty.push(vol)
  }
  return dirty
}

const _objectIds = new WeakMap<object, number>()
let _nextObjectId = 1

/**
 * A stable number for an object's identity, for cache keys that must notice a
 * replaced buffer or array even when the new one has the same length.
 */
export function objectId(o: object): number {
  let id = _objectIds.get(o)
  if (id === undefined) {
    id = _nextObjectId++
    _objectIds.set(o, id)
  }
  return id
}
