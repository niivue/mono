import { vec3 } from 'gl-matrix'
import { maybeDecompress } from '@/codecs/NVGz'
import { fetchedHref } from '@/documentLinkData'
import { log } from '@/logger'
import * as NVLoader from '@/NVLoader'
import type {
  LengthUnit,
  LUT,
  MeshFromUrlOptions,
  MeshKind,
  MZ3,
  NVConnectomeData,
  NVConnectomeOptions,
  NVMeshLayer,
  NVMesh as NVMeshType,
  NVTractData,
  NVTractOptions,
} from '@/NVTypes'
import {
  connectomeExtensions,
  extrude,
  getConnectomeReader,
  isConnectomeExtension,
} from './connectome'
import { defaultConnectomeOptions } from './connectome/fileData'
import { compositeLayers, createLayer, loadLayersFromOptions } from './layers'
import { generateNormals } from './normals'
import { meshReaderModules } from './readers/_registry'
import { probeVTKContent, readVTKLines } from './readers/vtk'
import {
  computeAllScalarMeta,
  defaultTractOptions,
  getTractReader,
  isTractExtension,
  recolorTract as recolorTractData,
  tessellate,
  tractExtensions,
} from './tracts'
import { loadTractScalars } from './tracts/scalars'
import { packColor, packRGBA8 } from './vertexFormat'
import * as meshWriters from './writers'
import { writeMesh } from './writers'

type MeshReader = {
  extensions?: string[]
  read: (buffer: ArrayBuffer) => Promise<MZ3>
}

const readerModules: Record<string, MeshReader> = meshReaderModules
const readerByExt = NVLoader.buildExtensionMap(readerModules)

export function meshWriteExtensions(): string[] {
  return meshWriters.writeExtensions()
}

export { generateNormals, writeMesh }

/** All supported mesh-family extensions (triangulated mesh + tract + connectome). */
export function meshExtensions(): string[] {
  return [
    ...Array.from(readerByExt.keys()),
    ...tractExtensions(),
    ...connectomeExtensions(),
  ].sort()
}

export function registerExternalReader(
  fromExt: string,
  toExt: string,
  converter: (
    buffer: ArrayBuffer,
  ) => ArrayBuffer | Uint8Array | Promise<ArrayBuffer | Uint8Array>,
): void {
  NVLoader.registerConvertedReader(
    readerByExt,
    'mesh',
    fromExt,
    toExt,
    converter,
  )
}

export function createMesh(
  positions: Float32Array,
  indices: Uint32Array,
  colors: Uint32Array,
  options: Record<string, unknown> = {},
): NVMeshType {
  const kind = (options.kind ?? 'mesh') as MeshKind
  const defaults = {
    kind,
    shaderType: 'phong',
    sliceShaderType: '',
    opacity: 1.0,
    color: [1, 1, 1, 1] as [number, number, number, number],
    isColorbarVisible: false,
    isLegendVisible: true,
    layers: [] as NVMeshLayer[],
    perVertexColors: null as Uint32Array | null,
    mz3: kind === 'mesh' ? { positions, indices } : null,
    trx: null,
    jcon: null,
    tractOptions: null,
    connectomeOptions: null,
  }
  const opts = { ...defaults, ...options }
  return {
    positions,
    indices,
    colors,
    ...meshExtents(positions),
    clipPlane: new Float32Array([0.0, 0.0, 0.0, 0.0]),
    ...opts,
  } as NVMeshType
}

export function meshFormat(url: string | File, name?: string): string {
  return NVLoader.resolveFormat(
    url,
    name,
    (e) =>
      readerByExt.has(e) || isTractExtension(e) || isConnectomeExtension(e),
  ).ext
}

export async function loadMesh(mesh: MeshFromUrlOptions): Promise<NVMeshType> {
  // Resolved before the fetch starts, so a route change mid-load cannot move it.
  const href = typeof mesh.url === 'string' ? fetchedHref(mesh.url) : undefined
  const loaded = await loadMeshData(mesh)
  loaded._fetchedUrl = href
  loaded._sourceName = mesh.name ?? ''
  loaded._sourceUnit = mesh.spatialUnit ?? 'mm'
  return loaded
}

async function loadMeshData(mesh: MeshFromUrlOptions): Promise<NVMeshType> {
  const ext = meshFormat(mesh.url, mesh.name)

  // Dispatch to tract loading
  if (isTractExtension(ext)) {
    return loadTract(mesh, ext)
  }
  // Dispatch to connectome loading
  if (isConnectomeExtension(ext)) {
    return loadConnectome(mesh, ext)
  }

  // VTK content-based dispatch: same .vtk extension can be mesh or tract
  let prefetchedBuffer: ArrayBuffer | null = null
  if (ext === 'VTK') {
    const rawBuffer = await NVLoader.fetchFile(mesh.url)
    const buffer = await maybeDecompress(rawBuffer)
    if (probeVTKContent(buffer) === 'tract') {
      const tractData = readVTKLines(buffer)
      return buildTractMesh(mesh, tractData)
    }
    prefetchedBuffer = buffer // reuse for mesh path, avoid double fetch
  }

  // --- Triangulated mesh loading (existing path) ---
  const {
    url,
    rgba255,
    color: colorInput,
    layers: layerOptions,
    ...restOptions
  } = mesh
  // Convert rgba255 to color if provided, otherwise use color or default
  let color: [number, number, number, number] = [1, 1, 1, 1]
  if (rgba255) {
    color = [
      Math.min(1, Math.max(0, rgba255[0] / 255)),
      Math.min(1, Math.max(0, rgba255[1] / 255)),
      Math.min(1, Math.max(0, rgba255[2] / 255)),
      Math.min(1, Math.max(0, rgba255[3] / 255)),
    ]
  } else if (colorInput) {
    color = [
      Math.min(1, Math.max(0, colorInput[0])),
      Math.min(1, Math.max(0, colorInput[1])),
      Math.min(1, Math.max(0, colorInput[2])),
      Math.min(1, Math.max(0, colorInput[3])),
    ]
  }
  const result = prefetchedBuffer ?? (await NVLoader.fetchFile(url))
  let reader = readerByExt.get(ext)
  if (!reader || typeof reader.read !== 'function') {
    log.warn(`Unsupported mesh format "${ext}", falling back to MZ3 reader`)
    reader = readerByExt.get('MZ3')
  }
  if (!reader) {
    throw new Error(`No mesh reader available for extension ${ext}`)
  }
  const meshData = await reader.read(result)
  if (!meshData.positions || !meshData.indices) {
    throw new Error('Mesh reader did not return positions/indices')
  }
  scaleValues(meshData.positions, unitMM(mesh.spatialUnit))
  const numVerts = meshData.positions.length / 3
  const packedColors = new Uint32Array(numVerts)
  let perVertexColors: Uint32Array | null = null
  const a = Math.round(color[3] * 255)
  if (meshData.colors) {
    // Pack per-vertex colors from mesh file
    for (let i = 0; i < numVerts; i++) {
      packedColors[i] = packRGBA8(
        Math.round(meshData.colors[i * 3] * 255),
        Math.round(meshData.colors[i * 3 + 1] * 255),
        Math.round(meshData.colors[i * 3 + 2] * 255),
        a,
      )
    }
    perVertexColors = packedColors.slice()
  } else {
    packedColors.fill(packColor(color))
  }

  // Build layers from reader scalars and/or user-provided layer options
  const layers: NVMeshLayer[] = []

  // Auto-create layer from inline scalars returned by the mesh reader
  if (meshData.scalars && meshData.scalars.length > 0) {
    const nFrame = Math.max(1, Math.floor(meshData.scalars.length / numVerts))
    layers.push(
      createLayer(meshData.scalars, numVerts, {
        nFrame4D: nFrame,
        colormap: 'warm',
        opacity: 1.0,
        isColorbarVisible: true,
        colormapLabel: (meshData.colormapLabel as LUT) ?? null,
      }),
    )
  }

  // The file's own structure wins; a FreeSurfer surface, say, states none.
  const anatomicalStructurePrimary =
    meshData.anatomicalStructurePrimary || mesh.anatomicalStructurePrimary

  // Load external layer files if specified
  if (layerOptions && layerOptions.length > 0) {
    const externalLayers = await loadLayersFromOptions(
      layerOptions,
      meshData.positions,
      anatomicalStructurePrimary,
    )
    layers.push(...externalLayers)
  }

  // Composite layers over base colors
  if (layers.length > 0) {
    compositeLayers(perVertexColors, color, layers, packedColors)
  }

  // Build mesh options, storing color (not rgba255)
  const urlString = typeof url === 'string' ? url : url.name
  const opts = {
    ...restOptions,
    anatomicalStructurePrimary,
    color,
    url: urlString,
    name: restOptions.name ?? urlString,
    layers,
    perVertexColors,
  }
  return createMesh(meshData.positions, meshData.indices, packedColors, opts)
}

/** createMesh options shared by tract and connectome meshes. */
function displayOptions(mesh: MeshFromUrlOptions) {
  const url = typeof mesh.url === 'string' ? mesh.url : mesh.url.name
  return {
    opacity: mesh.opacity ?? 1.0,
    shaderType: mesh.shaderType ?? 'phong',
    sliceShaderType: mesh.sliceShaderType ?? '',
    ambient: mesh.ambient,
    specular: mesh.specular,
    shininess: mesh.shininess,
    color: mesh.color ?? [1, 1, 1, 1],
    url,
    name: mesh.name ?? url,
    spatialUnit: mesh.spatialUnit,
  }
}

/**
 * Build a tract mesh from pre-parsed NVTractData and mesh options.
 * Shared by loadTract() (format-specific readers) and VTK LINES dispatch.
 */
async function buildTractMesh(
  mesh: MeshFromUrlOptions,
  tractData: NVTractData,
): Promise<NVMeshType> {
  const scale = unitMM(mesh.spatialUnit)
  scaleValues(tractData.vertices, scale)
  // Load tract scalar layers (TSF → dpv, TXT → dps)
  if (mesh.layers && mesh.layers.length > 0) {
    await loadTractScalars(tractData, mesh.layers)
  }

  // Compute global_min/global_max for all scalar overlays
  computeAllScalarMeta(tractData)

  // Propagate mesh color to fixedColor if not explicitly set in tractOptions
  let fixedColor: [number, number, number, number] | undefined
  if (!mesh.tractOptions?.fixedColor) {
    if (mesh.rgba255) {
      fixedColor = [
        mesh.rgba255[0],
        mesh.rgba255[1],
        mesh.rgba255[2],
        mesh.rgba255[3],
      ]
    } else if (mesh.color) {
      fixedColor = [
        Math.round(mesh.color[0] * 255),
        Math.round(mesh.color[1] * 255),
        Math.round(mesh.color[2] * 255),
        Math.round(mesh.color[3] * 255),
      ]
    }
  }
  const tractOptions: NVTractOptions = {
    ...defaultTractOptions,
    // Not scaled up: a tract in metres is still anatomy.
    fiberRadius: defaultTractOptions.fiberRadius * Math.min(1, scale),
    ...(fixedColor && { fixedColor }),
    ...mesh.tractOptions,
  }

  const { positions, indices, colors } = tessellate(tractData, tractOptions)
  // Show colorbar automatically when using scalar coloring, unless explicitly overridden
  const hasScalarColor =
    tractOptions.colorBy.startsWith('dpv:') ||
    tractOptions.colorBy.startsWith('dps:')
  return createMesh(positions, indices, colors, {
    kind: 'tract' as MeshKind,
    trx: tractData,
    tractOptions,
    ...displayOptions(mesh),
    isColorbarVisible: mesh.isColorbarVisible ?? hasScalarColor,
  })
}

/**
 * Load a tract/streamline file, tessellate into cylinders, and return as NVMesh.
 */
async function loadTract(
  mesh: MeshFromUrlOptions,
  ext: string,
): Promise<NVMeshType> {
  const reader = getTractReader(ext)
  if (!reader) throw new Error(`No tract reader for extension ${ext}`)
  const buffer = await NVLoader.fetchFile(mesh.url)
  const tractData = await reader.read(buffer)
  return buildTractMesh(mesh, tractData)
}

/**
 * Load a connectome file, extrude nodes/edges into geometry, and return as NVMesh.
 */
async function loadConnectome(
  mesh: MeshFromUrlOptions,
  ext: string,
): Promise<NVMeshType> {
  const reader = getConnectomeReader(ext)
  if (!reader) throw new Error(`No connectome reader for extension ${ext}`)
  const buffer = await NVLoader.fetchFile(mesh.url)
  const fileData = await reader.read(buffer)
  const fileOptions = { ...defaultConnectomeOptions, ...fileData.options }
  scaleConnectome(fileData.data, fileOptions, unitMM(mesh.spatialUnit))
  // The caller's sizes are in mm.
  const connectomeOptions: NVConnectomeOptions = {
    ...fileOptions,
    ...mesh.connectomeOptions,
  }

  const { positions, indices, colors } = extrude(
    fileData.data,
    connectomeOptions,
  )
  return createMesh(positions, indices, colors, {
    kind: 'connectome' as MeshKind,
    jcon: fileData.data,
    connectomeOptions,
    ...displayOptions(mesh),
    isColorbarVisible: mesh.isColorbarVisible ?? true,
    isLegendVisible: mesh.isLegendVisible ?? true,
  })
}

/** Scale a connectome's nodes and drawn sizes, in place. */
function scaleConnectome(
  jcon: NVConnectomeData,
  options: NVConnectomeOptions,
  scale: number,
): void {
  for (const node of jcon.nodes) {
    node.x *= scale
    node.y *= scale
    node.z *= scale
  }
  options.nodeScale *= scale
  options.edgeScale *= scale
}

/** Millimeters in a mesh's unit. */
export function unitMM(unit: LengthUnit = 'mm'): number {
  const mm = { um: 1e-3, mm: 1, m: 1e3 }[unit]
  if (!mm) log.warn('Unknown mesh spatialUnit, read as mm')
  return mm ?? 1
}

function scaleValues(values: Float32Array, scale: number): void {
  if (scale === 1) return
  for (let i = 0; i < values.length; i++) values[i] *= scale
}

/** Scale a mesh with its source data and sizes, in place. */
export function scaleMesh(mesh: NVMeshType, scale: number): void {
  const { trx, tractOptions, jcon, connectomeOptions } = mesh
  scaleValues(mesh.positions, scale)
  Object.assign(mesh, meshExtents(mesh.positions))
  if (trx) scaleValues(trx.vertices, scale)
  if (tractOptions) {
    tractOptions.fiberRadius *= scale
    tractOptions.minLength *= scale
  }
  if (jcon && connectomeOptions) scaleConnectome(jcon, connectomeOptions, scale)
}

/**
 * Axis-aligned bounds of x,y,z triples (Infinity/-Infinity when empty).
 * A trailing partial triple is ignored rather than read as undefined (NaN).
 */
export function meshExtents(positions: Float32Array): {
  extentsMin: vec3
  extentsMax: vec3
} {
  let minX = Infinity
  let minY = Infinity
  let minZ = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  let maxZ = -Infinity
  for (let i = 0; i + 2 < positions.length; i += 3) {
    const x = positions[i]
    const y = positions[i + 1]
    const z = positions[i + 2]
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
    if (z < minZ) minZ = z
    if (z > maxZ) maxZ = z
  }
  const extentsMin = vec3.fromValues(minX, minY, minZ)
  const extentsMax = vec3.fromValues(maxX, maxY, maxZ)
  return { extentsMin, extentsMax }
}

function applyMeshGeometry(
  mesh: NVMeshType,
  result: {
    positions: Float32Array
    indices: Uint32Array
    colors: Uint32Array
  },
): void {
  mesh.positions = result.positions
  mesh.indices = result.indices
  mesh.colors = result.colors
  const { extentsMin, extentsMax } = meshExtents(result.positions)
  mesh.extentsMin = extentsMin
  mesh.extentsMax = extentsMax
}

/**
 * Re-tessellate a tract mesh with updated options.
 * Mutates the mesh's derived GPU-ready arrays in place.
 */
export function retessellateTract(mesh: NVMeshType): void {
  if (mesh.kind !== 'tract' || !mesh.trx || !mesh.tractOptions) return
  applyMeshGeometry(mesh, tessellate(mesh.trx, mesh.tractOptions))
}

/**
 * Recompute only vertex colors for a tract mesh without re-tessellating
 * cylinder geometry. Falls back to full retessellation if vertex counts differ.
 */
export function recolorTract(mesh: NVMeshType): void {
  if (mesh.kind !== 'tract' || !mesh.trx || !mesh.tractOptions) return
  if (
    mesh.colors &&
    recolorTractData(mesh.trx, mesh.tractOptions, mesh.colors)
  ) {
    return
  }
  applyMeshGeometry(mesh, tessellate(mesh.trx, mesh.tractOptions))
}

/**
 * Re-extrude a connectome mesh with updated options.
 * Mutates the mesh's derived GPU-ready arrays in place.
 */
export function reextrudeConnectome(mesh: NVMeshType): void {
  if (mesh.kind !== 'connectome' || !mesh.jcon || !mesh.connectomeOptions)
    return
  applyMeshGeometry(mesh, extrude(mesh.jcon, mesh.connectomeOptions))
}
