import * as NVCmaps from '@/cmap/NVCmaps'
import { createSphere } from '@/mesh/NVShapes'
import * as NVLoader from '@/NVLoader'
import type { NVConnectomeData, NVConnectomeOptions } from '@/NVTypes'
import type { ConnectomeFileData } from './fileData'
import { connectomeReaderModules } from './readers/_registry'

type ConnectomeReader = {
  extensions?: string[]
  read: (buffer: ArrayBufferLike) => Promise<ConnectomeFileData>
}

const registry = NVLoader.createExtensionRegistry<ConnectomeReader>(
  connectomeReaderModules,
)

export const connectomeExtensions = registry.extensions
export const isConnectomeExtension = registry.has
export const getConnectomeReader = registry.get

export type ExtrusionResult = {
  positions: Float32Array
  indices: Uint32Array
  colors: Uint32Array
}

// Cached unit icosphere (subdivisions=2) and 20-sided cylinder cos/sin tables
// to avoid rebuilding geometry and intermediate JS arrays per node/edge.
let unitSpherePos: Float32Array | null = null
let unitSphereIdx: Uint32Array | null = null
const CYL_SIDES = 20
const cylCos = new Float64Array(CYL_SIDES)
const cylSin = new Float64Array(CYL_SIDES)
for (let i = 0; i < CYL_SIDES; i++) {
  const a = (i * 2 * Math.PI) / CYL_SIDES
  cylCos[i] = Math.cos(a)
  cylSin[i] = Math.sin(a)
}
const CYL_VERTS = CYL_SIDES * 4 + 2
const CYL_INDICES = CYL_SIDES * 12

function getUnitSphere(): { pos: Float32Array; idx: Uint32Array } {
  if (!unitSpherePos || !unitSphereIdx) {
    const s = createSphere([0, 0, 0], 1, [1, 1, 1, 1], 2)
    unitSpherePos = new Float32Array(s.positions)
    unitSphereIdx = new Uint32Array(s.indices)
  }
  return { pos: unitSpherePos, idx: unitSphereIdx }
}

function packRgba32(c: number[]): number {
  const r = Math.min(255, Math.max(0, Math.round(c[0] * 255)))
  const g = Math.min(255, Math.max(0, Math.round(c[1] * 255)))
  const b = Math.min(255, Math.max(0, Math.round(c[2] * 255)))
  const a = Math.min(255, Math.max(0, Math.round((c[3] ?? 1) * 255)))
  return (r | (g << 8) | (b << 16) | (a << 24)) >>> 0
}

/**
 * Extrude connectome nodes into spheres and edges into cylinders.
 * Pure function: source data + options in, GPU-ready buffers out.
 */
export function extrude(
  data: NVConnectomeData,
  options: NVConnectomeOptions,
): ExtrusionResult {
  const { nodes, edges } = data

  if (nodes.length === 0) {
    return {
      positions: new Float32Array(0),
      indices: new Uint32Array(0),
      colors: new Uint32Array(0),
    }
  }

  // Build LUTs for colormapping
  const nodeLut = NVCmaps.lutrgba8(options.nodeColormap)
  const nodeLutNeg = options.nodeColormapNegative
    ? NVCmaps.lutrgba8(options.nodeColormapNegative)
    : null
  const edgeLut = NVCmaps.lutrgba8(options.edgeColormap)
  const edgeLutNeg = options.edgeColormapNegative
    ? NVCmaps.lutrgba8(options.edgeColormapNegative)
    : null

  const { pos: spherePos, idx: sphereIdx } = getUnitSphere()
  const sphereVerts = spherePos.length / 3
  const sphereIdxLen = sphereIdx.length

  // Pass 1: count active nodes and edges for exact single-allocation buffers
  let activeNodes = 0
  for (let i = 0; i < nodes.length; i++) {
    // Same test as the stamp pass (`radius <= 0` skips), so NaN sizes are counted.
    if (!(Math.abs(nodes[i].sizeValue) * options.nodeScale <= 0)) activeNodes++
  }
  let activeEdges = 0
  for (let i = 0; i < edges.length; i++) {
    const edge = edges[i]
    const absVal = Math.abs(edge.colorValue)
    if (absVal < options.edgeMin) continue
    if (options.edgeMax > 0 && absVal > options.edgeMax) continue
    if (!nodes[edge.first] || !nodes[edge.second]) continue
    if (absVal * options.edgeScale <= 0) continue
    activeEdges++
  }

  const totalVerts = activeNodes * sphereVerts + activeEdges * CYL_VERTS
  const totalIndices = activeNodes * sphereIdxLen + activeEdges * CYL_INDICES
  const positions = new Float32Array(totalVerts * 3)
  const indices = new Uint32Array(totalIndices)
  const colors = new Uint32Array(totalVerts)

  let vOff = 0
  let iOff = 0

  // Pass 2: stamp spheres directly into typed arrays
  for (let n = 0; n < nodes.length; n++) {
    const node = nodes[n]
    const radius = Math.abs(node.sizeValue) * options.nodeScale
    if (radius <= 0) continue
    const rgba32 = packRgba32(
      colormapLookup(
        node.colorValue,
        options.nodeMinColor,
        options.nodeMaxColor,
        nodeLut,
        nodeLutNeg,
      ),
    )
    const ox = node.x
    const oy = node.y
    const oz = node.z
    const pBase = vOff * 3
    for (let k = 0; k < spherePos.length; k += 3) {
      positions[pBase + k] = spherePos[k] * radius + ox
      positions[pBase + k + 1] = spherePos[k + 1] * radius + oy
      positions[pBase + k + 2] = spherePos[k + 2] * radius + oz
    }
    for (let k = 0; k < sphereIdxLen; k++) {
      indices[iOff++] = sphereIdx[k] + vOff
    }
    colors.fill(rgba32, vOff, vOff + sphereVerts)
    vOff += sphereVerts
  }

  // Pass 3: stamp cylinders directly into typed arrays (exact NVShapes.createCylinder parity)
  for (let e = 0; e < edges.length; e++) {
    const edge = edges[e]
    const absVal = Math.abs(edge.colorValue)
    if (absVal < options.edgeMin) continue
    if (options.edgeMax > 0 && absVal > options.edgeMax) continue
    const nodeA = nodes[edge.first]
    const nodeB = nodes[edge.second]
    if (!nodeA || !nodeB) continue
    const radius = absVal * options.edgeScale
    if (radius <= 0) continue
    const rgba32 = packRgba32(
      colormapLookup(
        edge.colorValue,
        options.edgeMin,
        options.edgeMax,
        edgeLut,
        edgeLutNeg,
      ),
    )
    const sx = nodeA.x
    const sy = nodeA.y
    const sz = nodeA.z
    const dx = nodeB.x
    const dy = nodeB.y
    const dz = nodeB.z
    let ax = dx - sx
    let ay = dy - sy
    let az = dz - sz
    const aLen = Math.hypot(ax, ay, az)
    if (aLen > 0) {
      ax /= aLen
      ay /= aLen
      az /= aLen
    }
    // Orthogonal basis matching NVShapes.createCylinder
    let vx: number
    let vy: number
    let vz: number
    if (Math.abs(az) > 0.9) {
      // cross(vNorm, [0, 1, 0]) = [-az, 0, ax]
      vx = -az
      vy = 0
      vz = ax
    } else {
      // cross(vNorm, [0, 0, 1]) = [ay, -ax, 0]
      vx = ay
      vy = -ax
      vz = 0
    }
    const vLen = Math.hypot(vx, vy, vz)
    if (vLen > 0) {
      vx /= vLen
      vy /= vLen
      vz /= vLen
    }
    // vY = cross(vNorm, vX)
    const ux = ay * vz - az * vy
    const uy = az * vx - ax * vz
    const uz = ax * vy - ay * vx

    const baseV = vOff
    // 1. Sides (2 * CYL_SIDES vertices)
    let pOff = baseV * 3
    for (let i = 0; i < CYL_SIDES; i++) {
      const c = cylCos[i]
      const s = cylSin[i]
      const nx = (vx * c + ux * s) * radius
      const ny = (vy * c + uy * s) * radius
      const nz = (vz * c + uz * s) * radius
      positions[pOff++] = sx + nx
      positions[pOff++] = sy + ny
      positions[pOff++] = sz + nz
      positions[pOff++] = dx + nx
      positions[pOff++] = dy + ny
      positions[pOff++] = dz + nz
      const i2 = baseV + i * 2
      const n2 = baseV + ((i + 1) % CYL_SIDES) * 2
      indices[iOff++] = i2
      indices[iOff++] = n2
      indices[iOff++] = i2 + 1
      indices[iOff++] = i2 + 1
      indices[iOff++] = n2
      indices[iOff++] = n2 + 1
    }
    // 2. Endcaps (2 centers + 2 * CYL_SIDES ring vertices)
    const startCenterIdx = baseV + CYL_SIDES * 2
    const endCenterIdx = startCenterIdx + 1
    positions[pOff++] = sx
    positions[pOff++] = sy
    positions[pOff++] = sz
    positions[pOff++] = dx
    positions[pOff++] = dy
    positions[pOff++] = dz
    const ringStart = startCenterIdx + 2
    for (let i = 0; i < CYL_SIDES; i++) {
      const c = cylCos[i]
      const s = cylSin[i]
      const nx = (vx * c + ux * s) * radius
      const ny = (vy * c + uy * s) * radius
      const nz = (vz * c + uz * s) * radius
      positions[pOff++] = sx + nx
      positions[pOff++] = sy + ny
      positions[pOff++] = sz + nz
      positions[pOff++] = dx + nx
      positions[pOff++] = dy + ny
      positions[pOff++] = dz + nz
      const curr = ringStart + i * 2
      const next = ringStart + ((i + 1) % CYL_SIDES) * 2
      indices[iOff++] = startCenterIdx
      indices[iOff++] = next
      indices[iOff++] = curr
      indices[iOff++] = endCenterIdx
      indices[iOff++] = curr + 1
      indices[iOff++] = next + 1
    }
    colors.fill(rgba32, baseV, baseV + CYL_VERTS)
    vOff += CYL_VERTS
  }

  return { positions, indices, colors }
}

/**
 * Map a scalar value through a colormap LUT, returning [r,g,b,a] in 0-1 range.
 * Supports positive and negative colormaps.
 */
export function colormapLookup(
  value: number,
  min: number,
  max: number,
  lut: Uint8ClampedArray,
  lutNeg: Uint8ClampedArray | null,
): [number, number, number, number] {
  const absVal = Math.abs(value)
  const activeLut = value < 0 && lutNeg ? lutNeg : lut
  const range = max - min
  const f = range > 0 ? Math.max(0, Math.min(1, (absVal - min) / range)) : 0
  const nColors = activeLut.length / 4
  const idx = Math.min(nColors - 1, Math.floor(f * (nColors - 1))) * 4
  return [
    activeLut[idx] / 255,
    activeLut[idx + 1] / 255,
    activeLut[idx + 2] / 255,
    activeLut[idx + 3] / 255,
  ]
}
