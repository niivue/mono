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
