import type { NVSlideColorLut } from './NVSlide'

const MAX_COLOR_LUTS = 8

/** Bounded LRU cache for uploaded 3D slide colour-table resources. */
export class ColorLutCache<T> {
  private readonly _entries = new Map<NVSlideColorLut, T>()

  getOrCreate(
    lut: NVSlideColorLut,
    create: (lut: NVSlideColorLut) => T | null,
    onEvict?: (entry: T) => void,
  ): T | null {
    const existing = this._entries.get(lut)
    if (existing !== undefined) {
      this._entries.delete(lut)
      this._entries.set(lut, existing)
      return existing
    }
    if (this._entries.size >= MAX_COLOR_LUTS) {
      const [oldest, entry] = this._entries.entries().next().value as [
        NVSlideColorLut,
        T,
      ]
      onEvict?.(entry)
      this._entries.delete(oldest)
    }
    const created = create(lut)
    if (created !== null) this._entries.set(lut, created)
    return created
  }

  clear(destroy: (entry: T) => void): void {
    for (const entry of this._entries.values()) destroy(entry)
    this._entries.clear()
  }
}
