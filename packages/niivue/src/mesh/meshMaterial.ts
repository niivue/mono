// Surface material of the phong and flat mesh shaders: how much of the colour
// shows on the unlit side (ambient), how strong the highlight is (specular) and
// how tight it is (shininess). Unset values keep the classic look, so meshes
// and documents without them render as before.

import type { NVMesh } from '@/NVTypes'

export const MESH_MATERIAL_KEYS = ['ambient', 'specular', 'shininess'] as const

const DEFAULTS = { ambient: 0.35, specular: 0.2, shininess: 10 }

type MeshMaterial = Partial<Pick<NVMesh, (typeof MESH_MATERIAL_KEYS)[number]>>

const pick = (v: number | undefined, fallback: number, min: number) =>
  v !== undefined && Number.isFinite(v) && v >= min ? v : fallback

/** [ambient, specular, shininess] for the shaders; an unusable value (not finite, negative, or a shininess of 0) uses the default. */
export function meshMaterial(m: MeshMaterial): [number, number, number] {
  return [
    pick(m.ambient, DEFAULTS.ambient, 0),
    pick(m.specular, DEFAULTS.specular, 0),
    // Not Number.MIN_VALUE: it rounds to 0 in float32 and pow(0, 0) is undefined.
    pick(m.shininess, DEFAULTS.shininess, 1e-6),
  ]
}

/** The material keys of a mesh update whose value is unusable. */
export function invalidMaterialKeys(update: MeshMaterial): string[] {
  const used = meshMaterial(update)
  return MESH_MATERIAL_KEYS.filter(
    (key, i) => update[key] !== undefined && used[i] !== update[key],
  )
}
