// One atlas texture per GL context (or GPU device) and atlas image, shared by
// every text renderer drawing it: N text overlays upload a font once, not N
// times. Reference counted; the last release frees the texture.

import type { UIKitAtlasSource } from './glTextRenderer'

export class AtlasCache<Owner extends object, Texture> {
  private readonly byOwner = new WeakMap<
    Owner,
    Map<UIKitAtlasSource, { texture: Texture; refs: number }>
  >()

  constructor(
    private readonly upload: (owner: Owner, atlas: UIKitAtlasSource) => Texture,
    private readonly free: (owner: Owner, texture: Texture) => void,
  ) {}

  acquire(owner: Owner, atlas: UIKitAtlasSource): Texture {
    let textures = this.byOwner.get(owner)
    if (!textures) {
      textures = new Map()
      this.byOwner.set(owner, textures)
    }
    let entry = textures.get(atlas)
    if (!entry) {
      entry = { texture: this.upload(owner, atlas), refs: 0 }
      textures.set(atlas, entry)
    }
    entry.refs++
    return entry.texture
  }

  release(owner: Owner, atlas: UIKitAtlasSource): void {
    const textures = this.byOwner.get(owner)
    const entry = textures?.get(atlas)
    if (!entry || --entry.refs > 0) return
    this.free(owner, entry.texture)
    textures?.delete(atlas)
  }
}
