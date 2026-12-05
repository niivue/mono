// GPU resources shared by every uikit renderer on a GL context (or GPU device),
// so N overlays (or N text labels) cost one program, pipeline and font atlas,
// not N: low-end devices have far less GPU memory than development machines.

import type { UIKitAtlasSource } from './glTextRenderer'

// A restored WebGL context keeps its object but none of its resources, so a
// context's entries are forgotten when it is lost. (A lost GPU device is
// replaced by a new one, so its entries just go unused.)
export function forgetOnLoss(owner: object, forget: () => void): void {
  const canvas = (owner as { canvas?: EventTarget }).canvas
  canvas?.addEventListener?.('webglcontextlost', forget, { once: true })
}

/**
 * One `make()` per owner and key, kept for the owner's life (programs and
 * pipelines are small and a context needs few): every renderer of a kind
 * shares it. Callers must not delete it.
 */
export function shared<Owner extends object, V>(
  cache: WeakMap<Owner, Map<string, V>>,
  owner: Owner,
  key: string,
  make: () => V,
): V {
  let byKey = cache.get(owner)
  if (!byKey) {
    byKey = new Map()
    cache.set(owner, byKey)
    forgetOnLoss(owner, () => cache.delete(owner))
  }
  let value = byKey.get(key)
  if (value === undefined) {
    value = make()
    byKey.set(key, value)
  }
  return value
}

const epochs = new WeakMap<object, Map<string, object>>()

/**
 * A token replaced when `owner`'s WebGL context is lost: a resource made under
 * an older token is dead. A WeakMap read, not a per-draw `isTexture` (a sync
 * GPU-process round trip in Chromium).
 */
export function contextEpoch(owner: object): object {
  return shared(epochs, owner, 'epoch', () => ({}))
}

/** Atlas textures by image, reference counted: the last release frees one. */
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
      forgetOnLoss(owner, () => this.byOwner.delete(owner))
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
