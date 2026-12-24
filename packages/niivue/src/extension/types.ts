/**
 * NiiVue Extension API — shared type definitions.
 *
 * Small standalone types used by the extension context and by extensions.
 * The context class itself lives in `./context.ts`.
 */

import type { VoxelBox } from '@/drawing/voxelBox'
import type { NVEventMap } from '@/NVEvents'
import type {
  MrsVolumeMeta,
  NIFTI1,
  NIFTI2,
  NVImage,
  TypedVoxelArray,
} from '@/NVTypes'

// ============================================================
// Shared geometry types
// ============================================================

/**
 * Volume dimensions in RAS voxel space.
 * Extracted from `NVImage.dimsRAS` (indices 1–3).
 */
export interface DrawingDims {
  dimX: number
  dimY: number
  dimZ: number
}

export type { VoxelBox }

// ============================================================
// Slice pointer events (high-level, pre-computed)
// ============================================================

/**
 * High-level event emitted when the pointer interacts with a 2D slice.
 * NiiVue pre-computes the voxel and mm coordinates from the hit test.
 */
export interface SlicePointerEvent {
  /** RAS voxel coordinate under the cursor (rounded to nearest integer). */
  voxel: [number, number, number]
  /** World mm coordinate of the intersection point. */
  mm: [number, number, number]
  /** Which slice orientation was hit (0=axial, 1=coronal, 2=sagittal). */
  sliceType: number
  /** Pixel X, as `nv.clientToCanvas` returns it (bounds-local, device pixels). */
  canvasX: number
  /** Pixel Y, as `nv.clientToCanvas` returns it (bounds-local, device pixels). */
  canvasY: number
  /** The original DOM PointerEvent (for button / modifier key checks). */
  pointerEvent: PointerEvent
}

/**
 * Extension-specific event map, extending NiiVue's built-in events.
 */
export type NVExtensionEventMap = NVEventMap

// ============================================================
// Data access interfaces
// ============================================================

/**
 * Read-only live access to the background volume's data.
 * All properties are getters — always reflect the current state.
 */
export interface BackgroundVolumeAccess {
  /** Raw image data in header voxel order. */
  readonly img: TypedVoxelArray
  /** NIFTI header. */
  readonly hdr: NIFTI1 | NIFTI2
  /** Volume dimensions in RAS space. */
  readonly dims: DrawingDims
  /** Voxel size in mm `[sx, sy, sz]`. */
  readonly voxelSizeMM: [number, number, number]
  /** Display min intensity (may change via contrast drag). */
  readonly calMin: number
  /** Display max intensity (may change via contrast drag). */
  readonly calMax: number
  /** Robust 2nd-percentile intensity. */
  readonly robustMin: number
  /** Robust 98th-percentile intensity. */
  readonly robustMax: number
  /** Absolute minimum intensity in the volume. */
  readonly globalMin: number
  /** Absolute maximum intensity in the volume. */
  readonly globalMax: number

  /**
   * Image intensity data in RAS voxel order as Float32Array.
   *
   * Indexed as `data[rx + ry * dimX + rz * dimX * dimY]` — same coordinate
   * space as the drawing bitmap. When the volume is already in RAS order,
   * this is a zero-copy view of the original data. Otherwise a reordered
   * copy is created and cached.
   *
   * Values are **raw** (not scaled by scl_slope / scl_inter).
   * Returns null if no image data is available.
   */
  readonly imgRAS: Float32Array | null

  /**
   * The part of `imgRAS` inside `box` (inclusive RAS voxel indices): a
   * Float32Array of the box's size, x fastest, read straight from the volume.
   * An edit confined to a small region of a large volume (a magic wand with a
   * maximum distance) needs only this, and unless the volume is already
   * Float32 in RAS order `imgRAS` allocates a whole-volume copy.
   *
   * Values are **raw**, as in `imgRAS`. Returns null if no image data is
   * available; throws a RangeError when `box` is not inside the volume.
   */
  imgRASRegion(box: VoxelBox): Float32Array | null
}

/**
 * Read-only access to a loaded complex MRSI (spectroscopic imaging) volume's
 * retained FID buffer and spectral metadata, plus a helper to build derived
 * scalar overlays (e.g. metabolite maps) sharing its spatial grid. Returned by
 * `context.mrs`; null when no MRSI volume is loaded.
 */
export interface MrsVolumeAccess {
  /** The MRSI volume's id (for `addMrsiSignal` / attachment). */
  readonly id: string
  /** Interleaved re/im complex FID in NIfTI native voxel order. */
  readonly complexData: Float32Array
  /** Spectral metadata (spectrometer freq, nucleus, dwell, nPoints, nTransients). */
  readonly meta: MrsVolumeMeta
  /** Spatial dimensions in RAS space. */
  readonly dims: DrawingDims
  /**
   * Build a derived scalar overlay (native voxel order, length
   * `dimX*dimY*dimZ`) that shares this volume's grid/affine — e.g. a
   * range-integration metabolite map. Add it via `context.addVolume(...)`.
   */
  makeScalarOverlay(data: Float32Array, name: string): NVImage
  /**
   * Snap a world-mm coordinate to the centre of the MRSI voxel that contains
   * it (round-trip mm -> nearest voxel -> mm), for placing a crosshair/marker
   * exactly on the coarse spectroscopy grid cell being sampled. Returns null
   * when `mm` falls outside the MRSI grid (so the caller can leave the
   * crosshair free over the surrounding anatomy).
   */
  voxelCenterMm(mm: [number, number, number]): [number, number, number] | null
}

/** Handle returned by `acquireSharedBuffer()`. */
export interface SharedBufferHandle {
  /** Uint8Array view over the SharedArrayBuffer — both threads can access. */
  readonly view: Uint8Array
  /** Restore the original drawing buffer. Must be called when done. */
  release(): void
}

/**
 * Live access to the drawing layer's data and write-back actions.
 */
export interface DrawingAccess {
  /** Current drawing bitmap (Uint8Array in RAS voxel order). Live reference. */
  readonly bitmap: Uint8Array
  /** Volume dimensions in RAS space. */
  readonly dims: DrawingDims
  /** Voxel size in mm `[sx, sy, sz]`. */
  readonly voxelSizeMM: [number, number, number]

  /**
   * Copy a new bitmap into the drawing volume and refresh the display.
   * Equivalent to `drawVol.img.set(bitmap); nv.refreshDrawing()`. Does not
   * touch the undo stack: call `pushUndo()` first for an edit that should be
   * undoable.
   */
  update(bitmap: Uint8Array): void

  /**
   * Copy `voxels` into the part of the drawing inside `box` (inclusive RAS
   * voxel indices) and refresh the display. `voxels` holds the box's voxels,
   * x fastest (`box` size in x * y * z values). Unlike `update()`, only the
   * box is converted and uploaded, and `drawingChanged` reports the box, so
   * the cost follows the edit rather than the volume. Does not touch the undo
   * stack. Throws a RangeError when `box` is not inside the drawing or
   * `voxels` is not the box's size.
   */
  updateRegion(box: VoxelBox, voxels: Uint8Array): void

  /**
   * Push the current bitmap onto the undo stack so the next `drawUndo()`
   * restores it. Call once before a committed `update()` or `updateRegion()`
   * (not before every hover preview). Equivalent to `nv.drawAddUndoBitmap()`.
   */
  pushUndo(): void

  /**
   * Refresh the drawing display without changing data.
   * Use after in-place modifications (e.g., SharedArrayBuffer writes).
   */
  refresh(): void

  /**
   * Replace the drawing volume's backing buffer with a SharedArrayBuffer
   * for zero-copy worker communication.
   *
   * Returns a handle whose `.view` is a Uint8Array over the SharedArrayBuffer.
   * Call `.release()` to restore the original buffer.
   *
   * Requires cross-origin isolation (COOP+COEP) for SharedArrayBuffer.
   */
  acquireSharedBuffer(): SharedBufferHandle
}
