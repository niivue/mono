// A UIKit overlay of text labels on any host canvas (NiiVue or a bare
// UIKitCanvasHost). Pressing a label fires its `onPress` and starts a drag
// that moves it; release fires `onMove` once if it moved. The app keeps the
// labels (text, place, style) and edits them through add/update; this only
// draws, picks and drags. Add it to a `UIKitControls` layer.

import {
  UIKitEntryOverlay,
  type UIKitEntryOverlayOptions,
  type UIKitGeometry,
} from './overlayParts'
import { unscaleBox } from './rect'
import type { UIKitFont } from './text/font'
import {
  buildTextLabel,
  DEFAULT_TEXT_LABEL_STYLE,
  layoutTextLabel,
  scaleTextLabel,
  type TextLabelLayout,
  type TextLabelSpec,
  type TextLabelStyle,
  textLabelContains,
} from './textLabel'

export interface UIKitTextLabelOverlayOptions
  extends UIKitEntryOverlayOptions<TextLabelStyle> {}

interface TextLabelEntry {
  spec: TextLabelSpec
  style: TextLabelStyle
  layout: TextLabelLayout | null
}

const MODEL = {
  defaultStyle: DEFAULT_TEXT_LABEL_STYLE,
  scale: scaleTextLabel,
  layout: layoutTextLabel,
  contains: textLabelContains,
  unscale: (l: TextLabelLayout, k: number): TextLabelLayout => ({
    ...l,
    ...unscaleBox(l, k),
    rows: l.rows.map((r) => ({ ...r, x: r.x / k, y: r.y / k })),
    sizePx: l.sizePx / k,
    outlineWidthPx: l.outlineWidthPx / k,
  }),
}

export class UIKitTextLabelOverlay extends UIKitEntryOverlay<
  TextLabelSpec,
  TextLabelStyle,
  TextLabelLayout,
  TextLabelEntry
> {
  readonly hoverCursor = 'move'
  // The press point's offset from the label's anchor, and where it started.
  private grab = { dx: 0, dy: 0, x: 0, y: 0 }

  constructor(font: UIKitFont, options: UIKitTextLabelOverlayOptions = {}) {
    super(font, MODEL, options)
  }

  /** Add a label, or replace the one with the same id. */
  addLabel(spec: TextLabelSpec): void {
    this.upsert(spec, (style) => ({ spec, style, layout: null }))
    this.invalidate()
  }

  setLabels(specs: readonly TextLabelSpec[]): void {
    this.replaceAll(specs, (spec) => this.addLabel(spec))
  }

  removeLabel(id: string): void {
    this.remove(id)
  }

  updateLabel(id: string, patch: Partial<Omit<TextLabelSpec, 'id'>>): void {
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
    const entry = this.entries.get(this.pressedId ?? '')
    if (!entry) {
      this.setHover(this.hitEntry(x, y))
      return false
    }
    const k = this.entries.scale
    entry.spec = {
      ...entry.spec,
      x: (x + this.grab.dx) / k,
      y: (y + this.grab.dy) / k,
    }
    entry.layout = null
    this.invalidate()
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
    const entry = this.entries.get(this.pressedId ?? '')
    this.pressedId = null
    if (!entry) return
    const { id, x, y, onMove } = entry.spec
    if (x !== this.grab.x || y !== this.grab.y) onMove?.(id, x, y)
  }

  protected *geometry(): Iterable<UIKitGeometry> {
    for (const entry of this.entries.values())
      yield buildTextLabel(this.entries.layoutOf(entry))
  }
}
