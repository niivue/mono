/**
 * MR spectroscopic imaging (MRSI / CSI) scene controller.
 *
 * Wires an MRSI dataset into a NiiVue instance, reproducing the FSLeyes MRS
 * plugin workflow: overlay a low-resolution MRSI grid on a high-resolution
 * anatomy, move the crosshair to inspect a voxel's spectrum, and integrate a
 * ppm band across all voxels into a metabolite map.
 *
 * The spectral math (halve-first-point, exponential apodization, 0/1-order
 * phase, nucleus constants, ppm referencing, ppm-band integration) lives in
 * `signal/processing.ts`, ported verbatim from fsleyes-plugin-mrs. This module
 * wires that capability to a scene and adds the range-to-map tool plus FSL-MRS
 * display defaults. See `LICENSE.fsleyes-plugin-mrs` for the upstream BSD-3
 * license.
 *
 * Usage:
 * ```ts
 * import NiiVue, { MrsScene } from '@niivue/niivue'
 *
 * const nv = new NiiVue()
 * await nv.attachTo('gl1')
 * const scene = new MrsScene(nv)
 * await scene.load({
 *   anatomyUrl: '/signals/mrsi_T1.nii.gz',
 *   mrsiUrl: '/signals/mrsi.nii.gz',
 *   maskUrl: '/signals/mrsi_mask.nii.gz',
 * })
 * // move the crosshair -> the spectrum graph updates automatically
 * scene.setComponent('real')
 * await scene.makeMap([1.9, 2.1]) // NAA map
 * ```
 */

import type { NVExtensionContext } from '@/extension/context'
import type { MrsVolumeAccess } from '@/extension/types'
import type NiiVue from '@/NVControlBase'
import type {
  NVImage,
  NVSignal,
  NVSignalDisplay,
  SignalAnnotation,
} from '@/NVTypes'
import { integratePpmBandMap, PPM_RANGE } from '@/signal/processing'
import { dimensionsMatch } from '@/view/NVOrient'
import { getImageDataRAS } from '@/volume/utils'

/**
 * Default 1H metabolite peak labels (ppm), pinned to the bottom of the plot
 * (`y: -Infinity`) so they pan/zoom with the ppm window and hide when out of
 * range — the same NAA/Cr/Cho assignments used by `examples/svs.html`.
 */
export const PROTON_PEAK_ANNOTATIONS: SignalAnnotation[] = [
  { text: 'NAA', x: 2.0, y: Number.NEGATIVE_INFINITY },
  { text: 'Cr', x: 3.0, y: Number.NEGATIVE_INFINITY },
  { text: 'Cho', x: 3.2, y: Number.NEGATIVE_INFINITY },
]

/**
 * The default ppm display window for a nucleus: `PPM_RANGE[nucleus]` padded by
 * `pad` (fraction) on each side, mirroring the fsleyes MRS view's 10% padding.
 */
export function paddedPpmRange(nucleus: string, pad = 0.1): [number, number] {
  const r = PPM_RANGE[nucleus] ?? PPM_RANGE['1H']
  const lo = Math.min(r[0], r[1])
  const hi = Math.max(r[0], r[1])
  const p = (hi - lo) * pad
  return [lo - p, hi + p]
}

/**
 * FSL-MRS display defaults for a single-voxel crosshair spectrum: real
 * component, halve-first-point on, no transient averaging (one FID per voxel),
 * and the nucleus' padded ppm window.
 */
export function defaultSpectrumDisplay(
  nucleus: string,
): Partial<NVSignalDisplay> {
  return {
    mode: 'real',
    average: false,
    halveFirstPoint: true,
    ppmRange: paddedPpmRange(nucleus),
  }
}

/** Options for {@link makeMetaboliteMap}. */
export interface MetaboliteMapOptions {
  /** ppm band [lo, hi] to integrate */
  band: [number, number]
  /** integrate `|spectrum|` ('magnitude', default) or `real(spectrum)` */
  mode?: 'magnitude' | 'real'
  apodizeHz?: number
  /** 0th-order phase, degrees */
  phase0?: number
  /** 1st-order phase, milliseconds */
  phase1Ms?: number
  /** halve first FID point (default: true, FSL-MRS convention) */
  halveFirstPoint?: boolean
  /** overlay name; defaults to `SpecSum_{lo}_{hi}` (fsleyes range_tool naming) */
  name?: string
}

/**
 * Build a metabolite map overlay by integrating a ppm band across every voxel
 * of an MRSI volume — the port of fsleyes-plugin-mrs `range_tool.draw_overlay`.
 * Returns a derived scalar NVImage sharing the MRSI grid/affine; add it with
 * `nv.addVolume(map)` (or `MrsScene.makeMap`, which also styles it).
 */
export function makeMetaboliteMap(
  mrs: MrsVolumeAccess,
  opts: MetaboliteMapOptions,
): NVImage {
  const { dimX, dimY, dimZ } = mrs.dims
  const nVox3D = dimX * dimY * dimZ
  const m = mrs.meta
  const data = integratePpmBandMap(
    mrs.complexData,
    nVox3D,
    m.nPoints,
    m.nTransients,
    m.dwell,
    m.spectrometerFreq,
    m.nucleus,
    opts.band,
    {
      mode: opts.mode ?? 'magnitude',
      apodizeHz: opts.apodizeHz,
      phase0: opts.phase0,
      phase1Ms: opts.phase1Ms,
      halveFirstPoint: opts.halveFirstPoint ?? true,
    },
  )
  const lo = Math.min(opts.band[0], opts.band[1]).toFixed(1)
  const hi = Math.max(opts.band[0], opts.band[1]).toFixed(1)
  const name = opts.name ?? `SpecSum_${lo}_${hi}`
  return mrs.makeScalarOverlay(data, name)
}

/** Options for {@link MrsScene.load}. */
export interface MrsSceneOptions {
  /** anatomy (e.g. T1) loaded as the background volume; optional */
  anatomyUrl?: string | File
  /** the complex MRSI/CSI NIfTI, loaded as an overlay */
  mrsiUrl: string | File
  /** binary mask restricting the MRSI overlay to in-mask voxels; optional */
  maskUrl?: string | File
  /** colormap for the MRSI grid overlay (default 'warm') */
  mrsiColormap?: string
  /** opacity for the MRSI grid overlay (default 0.7) */
  mrsiOpacity?: number
  /**
   * Peak labels for the spectrum graph (ppm x, `y: -Infinity` pins to the plot
   * bottom). Defaults to {@link PROTON_PEAK_ANNOTATIONS} for a 1H nucleus.
   */
  annotations?: SignalAnnotation[]
  /** snap the crosshair to the MRSI voxel grid (default true). */
  snapToVoxel?: boolean
  /** restrict the MRSI overlay to in-mask voxels at load (default true). */
  mask?: boolean
}

/** Options for {@link MrsScene.makeMap}. */
export interface MakeMapOptions extends Omit<MetaboliteMapOptions, 'band'> {
  colormap?: string
  opacity?: number
}

/**
 * A small controller that wires an MRSI dataset into a NiiVue instance:
 * loads anatomy + MRSI grid (+ optional mask), shows the derived total-signal
 * map, and registers a crosshair-following spectrum on the graph. UI lives in
 * the demo; this object exposes the high-level operations the UI drives.
 */
export class MrsScene {
  readonly nv: NiiVue
  private ctx: NVExtensionContext
  // Held as objects: a newer scene in the viewer can reuse an id.
  private mrsi: NVImage | null = null
  /** this scene's crosshair-following spectrum */
  private signal: NVSignal | null = null
  /** the (hidden) mask volume used to modulate the MRSI overlay, if any */
  private mask: NVImage | null = null
  /** whether the brain mask is currently applied (so generated maps match) */
  private maskEnabled = false
  /** metabolite maps this scene added via {@link makeMap} */
  private maps: NVImage[] = []
  /** Bumped by every load and dispose, so an older load still reading yields. */
  private loadSeq = 0
  /** The latest anatomy load: when it settles, and whether it can still land. */
  private anatomy = { settled: Promise.resolve(), isOurs: () => false }
  private snapEnabled = false
  private snapping = false
  private snapListener: ((e: CustomEvent<{ mm?: number[] }>) => void) | null =
    null

  constructor(nv: NiiVue) {
    this.nv = nv
    this.ctx = nv.createExtensionContext()
  }

  /**
   * Live read-only access to THIS scene's MRSI volume's FID + metadata, or null
   * before {@link load} resolves. Does NOT fall back to the first global MRSI —
   * a scene with no bound volume owns nothing.
   */
  get mrs(): MrsVolumeAccess | null {
    return this.mrsiId ? this.ctx.mrsById(this.mrsiId) : null
  }

  /** id of this scene's MRSI volume; null before {@link load} or once removed. */
  get mrsiId(): string | null {
    return this.mrsiVol()?.id ?? null
  }

  private isInViewer(volume: NVImage): boolean {
    return this.nv.volumes.includes(volume)
  }

  /** The loaded MRSI NVImage, or undefined. */
  private mrsiVol(): NVImage | undefined {
    return this.mrsi && this.isInViewer(this.mrsi) ? this.mrsi : undefined
  }

  /**
   * Heuristic: do two volumes share RAS voxel DIMENSIONS (not full affine)?
   * Used only as a sanity gate for the mask — core modulation itself samples the
   * modulator through its overlay transform matrix and so tolerates any
   * co-registered grid; this gate just rejects an obviously mismatched mask.
   */
  private sameGrid(a: NVImage, b: NVImage | undefined): boolean {
    const da = a.dimsRAS
    const db = b?.dimsRAS
    return !!da && !!db && dimensionsMatch(da.slice(1, 4), db.slice(1, 4))
  }

  /**
   * Drop all per-scene bindings (crosshair signal, snap listener, volumes, mask
   * flag). Idempotent. Shared by {@link load} (so a reused controller / retry
   * can't carry stale bindings onto new volumes) and {@link dispose}.
   */
  private resetState(): void {
    this.removeSceneSignal()
    this.enableVoxelSnap(false)
    this.mrsi = null
    this.mask = null
    this.maskEnabled = false
    this.maps = []
  }

  /**
   * Load the scene: anatomy (background), MRSI grid (overlay shown as the
   * derived total-signal map), optional mask, and a crosshair-following
   * spectrum. After this resolves, moving the crosshair updates the spectrum.
   * A later load, {@link dispose} or a new scene in the viewer supersedes it:
   * it then resolves with nothing more added or bound ({@link mrs} is null).
   */
  async load(opts: MrsSceneOptions): Promise<void> {
    const seq = ++this.loadSeq
    this.resetState()
    // Suppress the anatomy colorbar: only the MRSI overlay's intensity scale
    // is meaningful, so it owns the (toggleable) colorbar.
    const anatomy = opts.anatomyUrl
      ? this.nv.loadVolumes([
          { url: opts.anatomyUrl, isColorbarVisible: false },
        ])
      : undefined
    // Taken once the anatomy load has claimed the scene, before it is awaited.
    const ticket = this.nv._volumeTickets
    const sceneIsOurs = this.nv._claimVolumeAdd()
    // Without an anatomy, wait for an older load's that can still land: it
    // would replace the volumes added here.
    const older = this.anatomy.isOurs() ? this.anatomy.settled : undefined
    if (anatomy)
      this.anatomy = {
        settled: anatomy.then(
          () => {},
          () => {},
        ),
        isOurs: sceneIsOurs,
      }
    const isCurrent = () => seq === this.loadSeq
    const superseded = () => !isCurrent() || !sceneIsOurs()
    let added: NVImage | null
    try {
      await (anatomy ?? older)
      if (superseded()) return
      added = await this.nv._addVolume(
        {
          url: opts.mrsiUrl,
          colormap: opts.mrsiColormap ?? 'warm',
          opacity: opts.mrsiOpacity ?? 0.7,
          isColorbarVisible: true,
        },
        ticket,
        isCurrent,
      )
    } catch (err) {
      if (superseded()) return
      throw err
    }
    if (superseded()) return
    // Bind to the volume just added (not the global-first MRSI), so a second
    // MrsScene over an instance that already holds an MRSI volume targets the
    // right one.
    const mrs = added?.id ? this.ctx.mrsById(added.id) : null
    if (!added || !mrs) {
      throw new Error(
        'MrsScene.load: the loaded MRSI volume is not complex/spectroscopic',
      )
    }
    this.mrsi = added
    // Restrict the MRSI overlay to in-mask (brain) voxels by modulating the
    // overlay's alpha with the mask (out-of-mask weight 0 -> transparent). The
    // mask is loaded as a hidden volume (opacity 0) and consumed only as the
    // modulator; calMin/calMax 0..1 so a 0/1 (or 0/255) binary mask yields a
    // clean 0/1 weight. See setMaskEnabled.
    if (opts.maskUrl) {
      try {
        const maskVol = await this.nv._addVolume(
          {
            url: opts.maskUrl,
            opacity: 0,
            calMin: 0,
            calMax: 1,
            isColorbarVisible: false,
          },
          ticket,
          () => isCurrent() && !!this.mrsiId,
        )
        if (superseded() || !maskVol) return
        // Modulation tolerates any co-registered grid, but a same-grid mask is
        // the intended case; warn (and skip) on a mismatch rather than masking
        // with a surprising reslice.
        if (this.sameGrid(maskVol, added)) {
          this.mask = maskVol
        } else {
          console.warn(
            'MrsScene: mask grid does not match the MRSI grid; mask ignored',
          )
        }
      } catch (err) {
        if (superseded()) return
        // Mask is a nicety; a failure should not break navigation.
        console.warn('MrsScene: mask load failed', err)
      }
    }
    const id = this.mrsiId
    if (!id) return // removed while the mask was read
    const annotations =
      opts.annotations ??
      (mrs.meta.nucleus === '1H' ? PROTON_PEAK_ANNOTATIONS : undefined)
    const signal = this.nv._addMrsiSignal(id, {
      name: 'MRSI spectrum',
      display: defaultSpectrumDisplay(mrs.meta.nucleus),
      annotations,
    })
    if (superseded()) {
      // By a `signalLoaded` listener, before the scene held its spectrum.
      const i = this.nv.signals.indexOf(signal)
      if (i >= 0) this.nv.removeSignal(i)
      return
    }
    this.signal = signal
    // Snap the crosshair onto the MRSI slab so the default view shows the grid
    // overlay AND a populated spectrum. The MRSI is typically a thin single
    // slice, which an arbitrary anatomy slice/crosshair will miss (the spectrum
    // would read the placeholder FID -> a flat line). Center on the
    // peak-signal voxel of the derived map (mirrors svs.html's setCrosshairPos).
    this.centerOnMrsiPeak()
    // Marker: snap the crosshair to the sampled MRSI voxel centre so the cursor
    // sits in the middle of the coarse grid cell being read (default on).
    this.enableVoxelSnap(opts.snapToVoxel ?? true)
    // Apply the brain mask by default (awaited so load() resolves after the
    // first masked render is committed).
    await this.setMaskEnabled(opts.mask ?? true)
  }

  /**
   * Toggle the mask restricting the MRSI overlay to in-mask (brain) voxels.
   * Alpha-modulates the MRSI overlay by the (hidden) mask volume: out-of-mask
   * voxels get weight 0 and are drawn transparent, revealing the anatomy. No-op
   * if no mask was loaded.
   *
   * Uses core scalar-overlay modulation (`setModulationImage(targetId,
   * modulatorId, modulateAlpha = 1)`): the colormap GPU prepass samples the mask
   * through its overlay transform matrix, so no per-voxel CPU baking, buffer
   * swap, or shadow copy is needed, and the masked map data stays intact.
   *
   * Returns the underlying render-update promise so callers can await the masked
   * render (no-op resolved promise when no mask was loaded).
   */
  setMaskEnabled(on: boolean): Promise<void> {
    const mask = this.mask
    if (!mask || !this.isInViewer(mask)) return Promise.resolve()
    const prev = this.maskEnabled
    this.maskEnabled = on
    // Apply (or clear) the mask on the MRSI overlay AND every generated map, so
    // a metabolite map does not show values outside the masked brain region.
    const targets = this.nv.volumes
      .filter((v) => v === this.mrsi || this.maps.includes(v))
      .flatMap((v) => v.id ?? [])
    const modId = on ? (mask.id ?? '') : ''
    return Promise.all(
      targets.map((id) => this.nv.setModulationImage(id, modId, 1)),
    )
      .then(() => undefined)
      .catch((err) => {
        // Keep maskEnabled in sync with what actually rendered, so a later
        // makeMap doesn't inherit a state the UI never committed.
        this.maskEnabled = prev
        throw err
      })
  }

  /**
   * Enable/disable crosshair snapping to the MRSI voxel grid. When on, moving
   * the crosshair over the slab quantizes it to the centre of the containing
   * spectroscopy voxel — a low-cost "voxel marker" that, with the coloured grid
   * overlay, shows exactly which coarse cell is being sampled. Outside the grid
   * the crosshair stays free (for precise anatomy navigation).
   */
  enableVoxelSnap(on: boolean): void {
    this.snapEnabled = on
    if (on && !this.snapListener) {
      this.snapListener = (e) => this.snapCrosshairToVoxel(e)
      this.ctx.on('locationChange', this.snapListener)
    } else if (!on && this.snapListener) {
      // Detach when disabled rather than gating in the handler — no retained
      // listener doing per-move work.
      this.ctx.off('locationChange', this.snapListener)
      this.snapListener = null
    }
  }

  private snapCrosshairToVoxel(e: CustomEvent<{ mm?: number[] }>): void {
    if (!this.snapEnabled || this.snapping) return
    const mm = e.detail?.mm
    const mrs = this.mrs
    if (!mm || mm.length < 3 || !mrs) return
    const cur: [number, number, number] = [mm[0], mm[1], mm[2]]
    const center = mrs.voxelCenterMm(cur)
    if (!center) return // crosshair is off the MRSI grid; leave it free
    const d = Math.hypot(
      center[0] - cur[0],
      center[1] - cur[1],
      center[2] - cur[2],
    )
    if (d < 1e-3) return // already centred; avoids a re-entrant snap loop
    // Guard re-entrancy: setCrosshairPos re-emits locationChange.
    this.snapping = true
    try {
      this.nv.setCrosshairPos(center)
    } finally {
      this.snapping = false
    }
  }

  /**
   * Move the crosshair to the MRSI voxel with the largest derived-map signal,
   * so the slab is on the displayed slice and the spectrum is non-trivial.
   */
  private centerOnMrsiPeak(): void {
    const vol = this.mrsiVol()
    if (!vol?.frac2mm) return
    // Search the peak in RAS voxel order so the index maps straight through
    // frac2mm (which is defined in RAS texture space). Iterating the native
    // `img` buffer and feeding native indices to frac2mm would land on the wrong
    // world location whenever the volume's storage order != RAS.
    const rasImg = getImageDataRAS(vol)
    const dimsRAS = vol.dimsRAS
    if (!rasImg || !dimsRAS) return
    const nx = dimsRAS[1]
    const ny = dimsRAS[2]
    const nz = dimsRAS[3]
    let best = 0
    let bestV = Number.NEGATIVE_INFINITY
    for (let i = 0; i < rasImg.length; i++) {
      if (rasImg[i] > bestV) {
        bestV = rasImg[i]
        best = i
      }
    }
    const x = best % nx
    const y = Math.floor(best / nx) % ny
    const z = Math.floor(best / (nx * ny))
    // RAS texture fraction (voxel centers) -> mm via frac2mm (column-major).
    const fx = (x + 0.5) / nx
    const fy = (y + 0.5) / ny
    const fz = (z + 0.5) / nz
    const m = vol.frac2mm
    const mm: [number, number, number] = [
      m[0] * fx + m[4] * fy + m[8] * fz + m[12],
      m[1] * fx + m[5] * fy + m[9] * fz + m[13],
      m[2] * fx + m[6] * fy + m[10] * fz + m[14],
    ]
    this.nv.setCrosshairPos(mm)
  }

  /** Index of this scene's spectrum signal, or -1. */
  private signalIndex(): number {
    return this.signal ? this.nv.signals.indexOf(this.signal) : -1
  }

  /** Remove this scene's crosshair signal if present (idempotent). */
  private removeSceneSignal(): void {
    const i = this.signalIndex()
    if (i >= 0) this.nv.removeSignal(i)
    this.signal = null
  }

  private updateDisplay(display: Partial<NVSignalDisplay>): void {
    const i = this.signalIndex()
    if (i >= 0) this.nv.setSignal(i, { display })
  }

  /** Index of the MRSI overlay volume, or -1. */
  private mrsiIndex(): number {
    return this.mrsi ? this.nv.volumes.indexOf(this.mrsi) : -1
  }

  /**
   * Set the MRSI grid overlay's colormap. The default `warm` matches FSLeyes;
   * the perceptually-uniform, colorblind-safe options `cividis`, `viridis`,
   * `magma`, and `lipari` ship with NiiVue.
   */
  setColormap(name: string): Promise<void> {
    const idx = this.mrsiIndex()
    return idx >= 0
      ? this.nv.setVolume(idx, { colormap: name })
      : Promise.resolve()
  }

  /**
   * Show/hide the colorbar. The MRSI overlay owns the only meaningful scale
   * (total signal: the ppm-band integral of |spectrum|, arbitrary units), so
   * the anatomy/mask colorbars are suppressed and this toggles the MRSI one.
   */
  showColorbar(visible: boolean): void {
    this.nv.isColorbarVisible = visible
  }

  /**
   * The MRSI overlay's intensity range, for driving a threshold UI.
   * `globalMin`/`globalMax` are the full data extent; `calMin`/`calMax` are the
   * current display window.
   */
  get mrsiCal(): {
    globalMin: number
    globalMax: number
    calMin: number
    calMax: number
  } | null {
    const v = this.mrsiVol()
    if (!v) return null
    return {
      globalMin: v.globalMin,
      globalMax: v.globalMax,
      calMin: v.calMin,
      calMax: v.calMax,
    }
  }

  /**
   * Set the MRSI overlay's lower display threshold (calMin). Because the overlay
   * uses MIN_TO_MAX with transparent-below-calMin, raising this hides
   * low-signal voxels (e.g. residual signal outside the head).
   */
  setThreshold(calMin: number): Promise<void> {
    const idx = this.mrsiIndex()
    return idx >= 0
      ? this.nv.setVolume(idx, { calMin, isTransparentBelowCalMin: true })
      : Promise.resolve()
  }

  /** Set the displayed spectral component. */
  setComponent(mode: NVSignalDisplay['mode']): void {
    this.updateDisplay({ mode })
  }

  /** Set exponential apodization (line-broadening) in Hz (0 = none). */
  setApodization(hz: number): void {
    this.updateDisplay({ apodizeHz: hz })
  }

  /** Set 0th-order (degrees) and 1st-order (milliseconds) phase correction. */
  setPhase(phase0Deg: number, phase1Ms: number): void {
    this.updateDisplay({ phase0: phase0Deg, phase1Ms })
  }

  /** Set the ppm display window [lo, hi]. */
  setPpmWindow(range: [number, number]): void {
    this.updateDisplay({ ppmRange: range })
  }

  /**
   * Integrate a ppm band into a metabolite map overlay and add it to the scene.
   * Mirrors the spectrum's current processing defaults (halve-first-point on).
   * Returns the added NVImage, or the map without adding it if superseded.
   */
  async makeMap(
    band: [number, number],
    opts: MakeMapOptions = {},
  ): Promise<NVImage> {
    const mrs = this.mrs
    if (!mrs) throw new Error('MrsScene.makeMap: no MRSI volume loaded')
    // Uniquify the overlay name so repeating a band gets a distinct label:
    // suffix " (n)" until the id is free.
    const lo = Math.min(band[0], band[1]).toFixed(1)
    const hi = Math.max(band[0], band[1]).toFixed(1)
    let name = opts.name ?? `SpecSum_${lo}_${hi}`
    if (this.nv.volumes.some((v) => v.id === name)) {
      let n = 2
      while (this.nv.volumes.some((v) => v.id === `${name} (${n})`)) n++
      name = `${name} (${n})`
    }
    const map = makeMetaboliteMap(mrs, {
      band,
      mode: opts.mode,
      apodizeHz: opts.apodizeHz,
      phase0: opts.phase0,
      phase1Ms: opts.phase1Ms,
      halveFirstPoint: opts.halveFirstPoint,
      name,
    })
    const seq = this.loadSeq
    const isCurrent = () => seq === this.loadSeq
    const added = await this.nv._addVolume(map, undefined, isCurrent)
    // Replaced: whatever now has this map's id is not ours to change.
    if (!added || !this.isInViewer(added)) return map
    if (isCurrent()) this.maps.push(added)
    await this.nv.setVolume(this.nv.volumes.indexOf(added), {
      colormap: opts.colormap ?? 'redyell',
      opacity: opts.opacity ?? 0.8,
      colormapType: 1, // zero-to-max, transparent below calMin
    })
    // Match the overlay: if the brain mask is on, restrict the new map to it too.
    const { mask } = this
    const isMasked = isCurrent() && this.maskEnabled && this.isInViewer(added)
    if (isMasked && mask?.id && this.isInViewer(mask) && added.id) {
      await this.nv.setModulationImage(added.id, mask.id, 1)
    }
    return added
  }

  /**
   * Release scene-owned resources: remove this scene's crosshair signal, detach
   * the snap listener, and dispose the extension context's subscriptions.
   *
   * NOTE: the scene's volumes (MRSI grid, hidden mask, generated metabolite
   * maps) are NOT removed — the controller exposes no single-volume removal to
   * extensions (only `removeAllVolumes`), which would clobber the host's other
   * volumes. Callers that own the whole instance should `removeAllVolumes()`.
   */
  dispose(): void {
    this.loadSeq++
    this.resetState()
    this.ctx.dispose()
  }
}
