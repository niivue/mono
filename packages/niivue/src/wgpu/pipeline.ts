// Shared WebGPU renderer setup helpers.

/** Straight-alpha "over" blend. */
const ALPHA_BLEND: GPUBlendState = {
  color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' },
  alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
}

/** Depth state for overlays drawn over everything without writing depth. */
export function overlayDepth(
  format: GPUTextureFormat = 'depth24plus',
): GPUDepthStencilState {
  return { depthWriteEnabled: false, depthCompare: 'always', format }
}

export function uniformBuffer(device: GPUDevice, size: number): GPUBuffer {
  return device.createBuffer({
    size,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
}

export function linearSampler(device: GPUDevice): GPUSampler {
  return device.createSampler({ magFilter: 'linear', minFilter: 'linear' })
}

function uniformEntry(
  visibility: GPUShaderStageFlags,
): GPUBindGroupLayoutEntry {
  return { binding: 0, visibility, buffer: { type: 'uniform' } }
}

/** Layout and group with a single uniform buffer at binding 0. */
export function uniformOnlyLayout(
  device: GPUDevice,
  visibility: GPUShaderStageFlags,
): GPUBindGroupLayout {
  return device.createBindGroupLayout({ entries: [uniformEntry(visibility)] })
}

export function uniformBindGroup(
  device: GPUDevice,
  layout: GPUBindGroupLayout,
  buffer: GPUBuffer,
): GPUBindGroup {
  return device.createBindGroup({
    layout,
    entries: [{ binding: 0, resource: { buffer } }],
  })
}

/** Bindings: 0 uniform, 1 2D texture, 2 sampler. */
export function texturedLayout(
  device: GPUDevice,
  uniformVisibility: GPUShaderStageFlags,
): GPUBindGroupLayout {
  return device.createBindGroupLayout({
    entries: [
      uniformEntry(uniformVisibility),
      { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: {} },
      { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
    ],
  })
}

/**
 * Alpha-blended pipeline with `vertex_main` / `fragment_main` entry points.
 * Returns the descriptor so callers can derive depth variants from it.
 */
export function alphaPipelineDesc(
  device: GPUDevice,
  o: {
    module: GPUShaderModule
    bindGroupLayouts: GPUBindGroupLayout[]
    format: GPUTextureFormat
    msaaCount?: number
    depthStencil?: GPUDepthStencilState
    primitive?: GPUPrimitiveState
    buffers?: GPUVertexBufferLayout[]
  },
): GPURenderPipelineDescriptor {
  return {
    layout: device.createPipelineLayout({
      bindGroupLayouts: o.bindGroupLayouts,
    }),
    multisample: { count: o.msaaCount ?? 1 },
    vertex: { module: o.module, entryPoint: 'vertex_main', buffers: o.buffers },
    fragment: {
      module: o.module,
      entryPoint: 'fragment_main',
      targets: [{ format: o.format, blend: ALPHA_BLEND }],
    },
    depthStencil: o.depthStencil,
    primitive: o.primitive ?? { topology: 'triangle-strip' },
  }
}

export type GrowableBufferKind = 'vertex' | 'index' | 'uniform' | 'storage'

function bufferUsage(kind: GrowableBufferKind): GPUBufferUsageFlags {
  switch (kind) {
    case 'vertex':
      return GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST
    case 'index':
      return GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST
    case 'uniform':
      return GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
    case 'storage':
      return GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
  }
}

/** GPU buffer that grows on demand (destroying or retiring its predecessor). */
export class GrowableBuffer {
  buffer: GPUBuffer | null = null
  private _bytes = 0

  constructor(
    private readonly _kind: GrowableBufferKind,
    private readonly _minBytes = 0,
    private readonly _growth = 1,
  ) {}

  /** Ensure capacity >= `bytes`; returns true when a new buffer was allocated. */
  ensure(
    device: GPUDevice,
    bytes: number,
    retire?: (old: GPUBuffer) => void,
  ): boolean {
    if (this.buffer && bytes <= this._bytes) return false
    if (this.buffer) {
      if (retire) retire(this.buffer)
      else this.buffer.destroy()
    }
    this._bytes = Math.max(bytes * this._growth, this._minBytes)
    this.buffer = device.createBuffer({
      size: this._bytes,
      usage: bufferUsage(this._kind),
    })
    return true
  }

  /** Ensure capacity, upload `data` at offset 0, and return the live buffer. */
  write(
    device: GPUDevice,
    data: ArrayBufferView<ArrayBuffer>,
    retire?: (old: GPUBuffer) => void,
  ): GPUBuffer {
    this.ensure(device, data.byteLength, retire)
    const buf = this.buffer as GPUBuffer
    device.queue.writeBuffer(buf, 0, data)
    return buf
  }

  destroy(): void {
    this.buffer?.destroy()
    this.buffer = null
    this._bytes = 0
  }
}
