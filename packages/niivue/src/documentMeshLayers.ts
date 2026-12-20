import type { NVDocumentMeshLayer } from './NVDocument'
import type { MeshLayerFromUrlOptions } from './NVTypes'

/**
 * Select the scalar-overlay layers of a URL-referenced document mesh that can
 * be reloaded on the URL path.
 *
 * When `reconstructMesh` restores a mesh from a URL (rather than embedded
 * geometry), layers are loaded via `loadLayersFromOptions`, which fetches each
 * layer by its URL. Layers that carry only embedded data (no URL) belong to
 * embedded meshes and cannot be reloaded here, so they are dropped. The filter
 * also narrows the optional `url` to a required `string` (or a list of label
 * URLs), matching `MeshLayerFromUrlOptions`.
 *
 * A pure function, so the rule is unit-tested apart from document
 * reconstruction (which fetches and decodes; see loadDocument.*.test.ts).
 */
export function selectUrlMeshLayers(
  layers?: NVDocumentMeshLayer[],
): MeshLayerFromUrlOptions[] | undefined {
  return layers?.filter(
    (layer): layer is NVDocumentMeshLayer & { url: string | string[] } =>
      typeof layer.url === 'string' || Array.isArray(layer.url),
  )
}
