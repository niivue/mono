// Surface material of the phong and flat mesh shaders: how much of the colour
// shows on the unlit side (ambient), how strong the highlight is (specular) and
// how tight it is (shininess). Unset values keep the classic look, so meshes
// and documents without them render as before.

export const MESH_MATERIAL_DEFAULTS = {
  ambient: 0.35,
  specular: 0.2,
  shininess: 10,
}

export type MeshMaterial = {
  ambient?: number
  specular?: number
  shininess?: number
}

/** [ambient, specular, shininess] for the shaders; an unusable value (not finite, negative, or a shininess of 0) uses the default. */
export function meshMaterial(m: MeshMaterial): [number, number, number] {
  const pick = (v: number | undefined, fallback: number, min: number) =>
    v !== undefined && Number.isFinite(v) && v >= min ? v : fallback
  const d = MESH_MATERIAL_DEFAULTS
  return [
    pick(m.ambient, d.ambient, 0),
    pick(m.specular, d.specular, 0),
    pick(m.shininess, d.shininess, Number.MIN_VALUE),
  ]
}

/** The material keys of a mesh update whose value is unusable. */
export function invalidMaterialKeys(update: MeshMaterial): string[] {
  const used = meshMaterial(update)
  return (['ambient', 'specular', 'shininess'] as const).filter(
    (key, i) => update[key] !== undefined && used[i] !== update[key],
  )
}
