import { chunkVolumeGrid } from '../src/index.ts'

// Forced tiling limit above real GPU per-chunk needs, with a 3-voxel gradient
// halo matching the renderer so exploded brick faces stay seam-free.
const DEVICE_LIMIT = 4096
/** @type {[number, number, number]} */
const HALO = [3, 3, 3]

export async function tileVolumeGrid(nv, grid) {
  const vol = nv.volumes?.[0]
  if (!vol?.dimsRAS) return
  const d = vol.dimsRAS
  vol.chunkPlan = chunkVolumeGrid([d[1], d[2], d[3]], grid, DEVICE_LIMIT, HALO)
  await nv.updateGLVolume()
}

export function applyChunkExplode(nv, explodeEl, explodeValEl) {
  const vol = nv.volumes?.[0]
  if (!vol) return { scale: 1, on: false }
  const scale = parseInt(explodeEl.value, 10) / 100
  const on = scale > 1.001
  vol.chunkExplode = on
    ? { enabled: true, scale: [scale, scale, scale] }
    : { enabled: false }
  explodeValEl.textContent = on ? `${scale.toFixed(2)}x` : 'off'
  return { scale, on }
}
