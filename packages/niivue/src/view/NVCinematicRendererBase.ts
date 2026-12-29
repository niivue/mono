import type { NVImage } from '@/NVTypes'
import {
  type BakedTransferFunction,
  CinematicCpuCache,
  type CinematicDrawing,
  type CinematicFrameOptions,
  CinematicFrameTimer,
  type CinematicGeometry,
  type CinematicPaqd,
  type CinematicTileInput,
  tileKey,
} from './NVCinematic'
import { NVRenderer } from './NVRenderer'

export interface CinematicTileStateBase {
  width: number
  height: number
  /** Frames accumulated since the last reset. */
  frame: number
  /** Everything that resets the accumulation (camera, size, scene, options). */
  key: string
  maxFrames: number
  usedThisFrame: boolean
}

/** Shared scene cache, tile lifecycle, and refinement timer for cinematic renderers. */
export abstract class NVCinematicRendererBase<
  TTex,
  TTile extends CinematicTileStateBase,
> extends NVRenderer {
  protected cpu = new CinematicCpuCache()
  protected huTex: TTex | null = null
  protected gradTex: TTex | null = null
  protected extTex: TTex | null = null
  protected matIdTex: TTex | null = null
  /** Slices of matIdTex holding ids; null when it is not on the volume grid. */
  protected matIdZRange: [number, number] | null = null
  protected matTable: TTex | null = null
  protected tfColor: TTex | null = null
  protected tfMat: TTex | null = null
  protected tfMaxA: TTex | null = null
  protected geometry: CinematicGeometry | null = null
  protected tf: BakedTransferFunction | null = null
  protected labelInfo: [number, number, number, number] = [0, 1, 0, 0]
  protected needsGradient = false
  protected needsExtinction = false
  protected tiles = new Map<number, TTile>()
  protected preparedThisFrame = false
  protected options: CinematicFrameOptions | null = null
  protected optionsKey = ''
  // Borrowed from the standard renderer; it owns the texture and its updates.
  protected overlayTex: TTex | null = null
  protected paqd: CinematicPaqd<TTex> | null = null
  protected overlayVersion = -1
  protected timer = new CinematicFrameTimer()
  protected isRefining = false
  protected initTried = false

  /** Label problem reported by the CPU cache (e.g. values above 254). */
  get labelProblem(): string {
    return this.cpu.labelProblem
  }

  /** Whether the last prepare left labels on. */
  get hasLabels(): boolean {
    return this.labelInfo[0] > 0.5
  }

  /** Mean GPU ms per refinement frame, or null (see CinematicFrameTimer). */
  get frameMs(): number | null {
    return this.timer.meanMs(this.isRefining)
  }

  protected abstract _deleteTexture(tex: TTex | null): void
  protected abstract _uploadIntensity(
    values: Uint16Array,
    dims: readonly number[],
  ): void
  protected abstract _uploadTF(tf: BakedTransferFunction): void
  protected abstract _createMaterialIds(dims: readonly number[]): TTex
  /** Write slices zMin..zMax (inclusive) of `ids`. */
  protected abstract _writeMaterialIds(
    ids: Uint8Array,
    dims: readonly number[],
    zMin: number,
    zMax: number,
  ): void
  protected abstract _uploadMaterialTable(materials: Float32Array): void
  protected abstract _createTile(width: number, height: number): TTile
  protected abstract _freeTile(tile: TTile): void

  protected _onOverlayChanged(): void {}
  protected _onBeginFrame(): void {}
  protected _onEndFrame(): void {}

  protected _prepareScene(
    vol: NVImage,
    labelVol: NVImage | null,
    drawing: CinematicDrawing | null,
    options: CinematicFrameOptions,
    overlayTex: TTex | null,
    paqd: CinematicPaqd<TTex> | null,
    overlayVersion: number,
  ): boolean {
    this.preparedThisFrame = true
    if (!this.isReady) return false
    if (
      overlayTex !== this.overlayTex ||
      paqd?.tex !== this.paqd?.tex ||
      ((overlayTex || paqd) && overlayVersion !== this.overlayVersion)
    ) {
      this.overlayTex = overlayTex
      this.paqd = paqd
      this.overlayVersion = overlayVersion
      for (const tile of this.tiles.values()) tile.key = ''
      this._onOverlayChanged()
    }
    const update = this.cpu.update(vol, labelVol, options, drawing)
    if (!update) return false
    if (update.intensity) {
      const { values, geometry } = update.intensity
      this._deleteTexture(this.huTex)
      this._deleteTexture(this.gradTex)
      this.matIdZRange = null
      this._uploadIntensity(values, geometry.dims)
      this.geometry = geometry
      this.needsGradient = true
      this.needsExtinction = true
    }
    if (update.geometry) {
      // Extinction is per mm; the gradient texture is per voxel, so it stays.
      this.geometry = update.geometry
      this.needsExtinction = true
    }
    if (update.tf) {
      this._uploadTF(update.tf)
      this.needsExtinction = true
    }
    if (update.labels) {
      const { ids, zRange, materials, info } = update.labels
      if (ids && zRange && this.geometry) {
        const { dims } = this.geometry
        const old = this.matIdZRange ?? [0, dims[2] - 1]
        if (!this.matIdZRange) {
          this._deleteTexture(this.matIdTex)
          this.matIdTex = this._createMaterialIds(dims)
        }
        // The old span too: its slices may have to be cleared.
        this._writeMaterialIds(
          ids,
          dims,
          Math.min(old[0], zRange[0]),
          Math.max(old[1], zRange[1]),
        )
        this.matIdZRange = zRange
      } else this._clearMaterialIds()
      this._uploadMaterialTable(materials)
      this.labelInfo = info
      this.needsExtinction = true
    }
    if (!this.gradTex || !this.tf || !this.geometry) return false
    if (options.opacityCorrection !== this.options?.opacityCorrection)
      this.needsExtinction = true
    this.options = options
    this.optionsKey = `${update.version}|${JSON.stringify(options)}`
    return true
  }

  protected _acquireTile(
    t: CinematicTileInput,
    options: CinematicFrameOptions,
  ): { tile: TTile; width: number; height: number } {
    const width = Math.max(1, Math.round(t.rect[2]))
    const height = Math.max(1, Math.round(t.rect[3]))
    const old = this.tiles.get(t.index)
    let tile: TTile
    if (old && old.width === width && old.height === height) {
      tile = old
    } else {
      if (old) this._freeTile(old)
      tile = this._createTile(width, height)
      this.tiles.set(t.index, tile)
    }
    tile.usedThisFrame = true
    const key = tileKey(this.optionsKey, t)
    if (key !== tile.key) {
      tile.key = key
      tile.frame = 0
    }
    tile.maxFrames = Math.max(1, Math.round(options.maxFrames))
    return { tile, width, height }
  }

  /** Before the tile loop. */
  beginFrame(): void {
    this._onBeginFrame()
    this.preparedThisFrame = false
    for (const tile of this.tiles.values()) tile.usedThisFrame = false
  }

  /**
   * After the tile loop: frees tiles not drawn this frame (and every volume
   * resource when none was, e.g. after leaving CINEMATIC) and reports whether
   * a drawn tile still refines, so the view schedules another frame.
   */
  endFrame(): boolean {
    let refining = false
    for (const [index, tile] of this.tiles) {
      if (!tile.usedThisFrame) {
        this._freeTile(tile)
        this.tiles.delete(index)
      } else if (tile.frame < tile.maxFrames) {
        refining = true
      }
    }
    if (this.tiles.size === 0 && !this.preparedThisFrame && this.gradTex)
      this._freeVolume()
    this.isRefining = refining
    this._onEndFrame()
    return refining
  }

  /** Labels off: a zero-filled 1x1x1 texture keeps the binding valid. */
  protected _clearMaterialIds(): void {
    this._deleteTexture(this.matIdTex)
    this.matIdTex = this._createMaterialIds([1, 1, 1])
    this.matIdZRange = null
  }

  protected _freeVolume(): void {
    for (const t of [
      this.huTex,
      this.gradTex,
      this.extTex,
      this.tfColor,
      this.tfMat,
      this.tfMaxA,
    ])
      this._deleteTexture(t)
    this.huTex = this.gradTex = this.extTex = null
    this.tfColor = this.tfMat = this.tfMaxA = null
    this.geometry = null
    this.overlayTex = null
    this.paqd = null
    this.overlayVersion = -1
    this.tf = null
    this.cpu = new CinematicCpuCache()
    this._clearMaterialIds()
    this.labelInfo = [0, 1, 0, 0]
  }
}
