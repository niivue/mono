// Surface material of the phong and flat mesh shaders: how much of the colour
// shows on the unlit side (ambient), how strong the highlight is (specular) and
// how tight it is (shininess). Unset values keep the classic look, so meshes
// and documents without them render as before.

import type { NVMesh } from '@/NVTypes'

export const MESH_MATERIAL_KEYS = ['ambient', 'specular', 'shininess'] as const

const DEFAULTS = { ambient: 0.35, specular: 0.2, shininess: 10 }

type MeshMaterial = Partial<Pick<NVMesh, (typeof MESH_MATERIAL_KEYS)[number]>>

const isUsable = (v: number | undefined, positive: boolean): v is number =>
  v !== undefined && Number.isFinite(v) && (positive ? v > 0 : v >= 0)

/** [ambient, specular, shininess] for the shaders; an unusable value (not finite, negative, or a shininess of 0) uses the default. */
export function meshMaterial(m: MeshMaterial): [number, number, number] {
  return [
    isUsable(m.ambient, false) ? m.ambient : DEFAULTS.ambient,
    isUsable(m.specular, false) ? m.specular : DEFAULTS.specular,
    // A shininess this small can flush to 0 on the GPU, and pow(0, 0) is undefined.
    isUsable(m.shininess, true)
      ? Math.max(m.shininess, 1e-6)
      : DEFAULTS.shininess,
  ]
}

/** The material keys of a mesh update whose value is unusable. */
export function invalidMaterialKeys(update: MeshMaterial): string[] {
  return MESH_MATERIAL_KEYS.filter(
    (key) =>
      update[key] !== undefined && !isUsable(update[key], key === 'shininess'),
  )
}
