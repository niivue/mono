// A UIKit overlay of text labels on any host canvas (NiiVue or a bare
// UIKitCanvasHost). Pressing a label fires its `onPress` and starts a drag
// that moves it; release fires `onMove` once if it moved. The app keeps the
// labels (text, place, style) and edits them through add/update; this only
// draws, picks and drags. Add it to a `UIKitControls` layer.

import type { UIKitOverlayFrame } from './hook'
import {
  UIKitDrawBundle,
  UIKitEntryOverlay,
  type UIKitEntryOverlayOptions,
  type UIKitGeometry,
} from './overlayParts'
import { rectContains, unscaleBox } from './rect'
import { scaleKeys } from './style'
import type { UIKitFont } from './text/font'
import {
  buildTextLabel,
  DEFAULT_TEXT_LABEL_STYLE,
  layoutTextLabel,
  type TextLabelLayout,
  type TextLabelSpec,
  type TextLabelStyle,
} from './textLabel'

export interface UIKitTextLabelOverlayOptions
  extends UIKitEntryOverlayOptions<TextLabelStyle> {}

export interface UIKitTextLabelSpec extends TextLabelSpec {
  /** Overrides the overlay's base style for this label. */
  style?: Partial<TextLabelStyle>
  /** False: still drawn, but not pressed or dragged (like a disabled button). */
  enabled?: boolean
  /** The pointer went down on the label (to select it, or open a menu). */
  onPress?: (id: string) => void
  /** A drag ended with the label at a new left middle, in spec units. */
  onMove?: (id: string, x: number, y: number) => void
}

interface TextLabelEntry {
  spec: UIKitTextLabelSpec
  style: TextLabelStyle
  layout: TextLabelLayout | null
}

const MODEL = {
  defaultStyle: DEFAULT_TEXT_LABEL_STYLE,
  scale: (spec: UIKitTextLabelSpec, style: TextLabelStyle, k: number) =>
    k === 1
      ? { spec, style }
      : {
          spec: scaleKeys(spec, ['x', 'y'], k),
          style: scaleKeys(style, ['sizePx', 'outlineWidthPx'], k),
        },
  layout: layoutTextLabel,
  contains: rectContains,
  unscale: (l: TextLabelLayout, k: number): TextLabelLayout => ({
    ...l,
    ...unscaleBox(l, k),
    rows: l.rows.map((r) => ({ ...r, x: r.x / k, y: r.y / k })),
    sizePx: l.sizePx / k,
    outlineWidthPx: l.outlineWidthPx / k,
  }),
}

// Off the canvas, UIKitControls reports the pointer at (-1, -1).
const isOffCanvas = (x: number, y: number) => x === -1 && y === -1

export class UIKitTextLabelOverlay extends UIKitEntryOverlay<
  UIKitTextLabelSpec,
  TextLabelStyle,
  TextLabelLayout,
  TextLabelEntry
> {
  readonly hoverCursor = 'move'
  // The press point's offset from the label's anchor, and where it started.
  private grab = { dx: 0, dy: 0, x: 0, y: 0 }
  // One bundle per label, drawn in order: a shared bundle draws every backing
  // before any text, so a front label's backing could not hide a rear's text.
  private readonly bundles = new Map<string, UIKitDrawBundle>()

  constructor(
    font: UIKitFont,
    private readonly options: UIKitTextLabelOverlayOptions = {},
  ) {
    super(font, MODEL, options)
  }

  /** Add a label, or replace the one with the same id. */
  addLabel(spec: UIKitTextLabelSpec): void {
    this.upsert(spec, (style) => ({ spec, style, layout: null }))
    if (spec.enabled === false && this.pressedId === spec.id)
      this.pointerCancel()
    this.invalidateLabel(spec.id)
  }

  setLabels(specs: readonly UIKitTextLabelSpec[]): void {
    this.replaceAll(specs, (spec) => this.addLabel(spec))
  }

  removeLabel(id: string): void {
    this.remove(id)
  }

  updateLabel(
    id: string,
    patch: Partial<Omit<UIKitTextLabelSpec, 'id'>>,
  ): void {
    const entry = this.entries.get(id)
    if (entry) this.addLabel({ ...entry.spec, ...patch, id })
  }

  /** The topmost enabled label at a canvas point: what a context menu opens on. */
  labelAt(x: number, y: number): string | null {
    return this.hitEntry(x, y)?.spec.id ?? null
  }

  pointerDown(x: number, y: number): boolean {
    const entry = this.hitEntry(x, y)
    if (!entry) return false
    const k = this.entries.scale
    const { id } = entry.spec
    this.pressedId = id
    this.grab = {
      dx: entry.spec.x * k - x,
      dy: entry.spec.y * k - y,
      x: entry.spec.x,
      y: entry.spec.y,
    }
    entry.spec.onPress?.(id)
    return true
  }

  pointerMove(x: number, y: number): boolean {
    const entry = this.pressed()
    // No hover styling (UIKitControls sets the cursor), so no hover redraw.
    if (!entry) return false
    // Dragged off the canvas: hold the last place on it.
    if (isOffCanvas(x, y)) return true
    const k = this.entries.scale
    entry.spec = {
      ...entry.spec,
      x: (x + this.grab.dx) / k,
      y: (y + this.grab.dy) / k,
    }
    entry.layout = null
    this.invalidateLabel(entry.spec.id)
    return true
  }

  pointerUp(x: number, y: number): boolean {
    if (this.pressedId === null) return false
    this.pointerMove(x, y)
    this.pointerCancel()
    return true
  }

  /** End the drag where it is; fires `onMove` if the label moved. */
  pointerCancel(): void {
    const entry = this.pressed()
    this.pressedId = null
    if (!entry) return
    const { id, x, y, onMove } = entry.spec
    if (x !== this.grab.x || y !== this.grab.y) onMove?.(id, x, y)
  }

  override drawOverlay(frame: UIKitOverlayFrame): void {
    if (this.entries.size === 0) return
    const rescaled = this.entries.rescale(frame.dpr)
    if (rescaled)
      for (const entry of this.entries.values()) this.relayout(entry)
    for (const [id, entry] of this.entries) {
      let bundle = this.bundles.get(id)
      if (!bundle) {
        bundle = new UIKitDrawBundle(this.font, this.options.requestRedraw)
        if (this.layer) bundle.bind(this.layer)
        this.bundles.set(id, bundle)
      }
      bundle.draw(
        frame,
        () => [buildTextLabel(this.entries.layoutOf(entry))],
        rescaled,
      )
    }
  }

  protected override invalidate(): void {
    super.invalidate()
    for (const bundle of this.bundles.values()) bundle.invalidate()
  }

  // The held label; '' is a valid id, so not looked up as `pressedId ?? ''`.
  private pressed(): TextLabelEntry | undefined {
    return this.pressedId === null
      ? undefined
      : this.entries.get(this.pressedId)
  }

  // Rebuild one label's geometry, not every label's.
  private invalidateLabel(id: string): void {
    const bundle = this.bundles.get(id)
    if (bundle) bundle.invalidate()
    else super.invalidate()
  }

  protected override remove(id: string): void {
    this.bundles.get(id)?.destroy()
    this.bundles.delete(id)
    super.remove(id)
  }

  override destroy(): void {
    super.destroy()
    for (const bundle of this.bundles.values()) bundle.destroy()
    this.bundles.clear()
  }

  // Drawn per label in drawOverlay.
  protected geometry(): Iterable<UIKitGeometry> {
    return []
  }
}
