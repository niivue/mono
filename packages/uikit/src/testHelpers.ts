// Stubs the unit tests share. Not part of the build (vite.config.ts excludes
// it from the declarations; nothing in the library imports it).

import { expect } from 'bun:test'
import type { UIKitKeyEvent } from './controls'
import type { ClipboardBridge } from './host'
import type { UIKitFontMetrics, UIKitGlyph } from './text/font'

const STUB = { distanceRange: 2, size: 50, textureSize: [64, 64] } as const

/** Advances 0.5 em, inked 0.7 em tall (the cap height). */
const GLYPH: UIKitGlyph = {
  plane: [0.05, 0, 0.4, 0.7],
  uv: [0, 0, 1, 1],
  xadv: 0.5,
}

/** Metrics where every char in `chars` is `GLYPH`. */
export function testMetrics(chars: Iterable<string>): UIKitFontMetrics {
  return { ...STUB, glyphs: new Map([...chars].map((ch) => [ch, GLYPH])) }
}

/** 'H' and a narrower-inked 'i', both advancing 0.5 em; cap height 0.7 em. */
export const HI_METRICS: UIKitFontMetrics = {
  ...STUB,
  glyphs: new Map([
    ['H', GLYPH],
    ['i', { plane: [0.05, 0, 0.1, 0.7], uv: [0, 0, 1, 1], xadv: 0.5 }],
  ]),
}

export function key(
  k: string,
  mods: Partial<UIKitKeyEvent> = {},
): UIKitKeyEvent {
  return {
    key: k,
    shiftKey: false,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
    ...mods,
  }
}

/** Type `text` one key per char. */
export function type(
  target: { keyDown(e: UIKitKeyEvent): boolean },
  text: string,
): void {
  for (const ch of text) target.keyDown(key(ch))
}

/** A clipboard that holds `held` for reads and records writes. */
export function fakeClipboard(held = '') {
  const written: string[] = []
  const clipboard: ClipboardBridge = {
    write: (text) => {
      written.push(text)
    },
    read: () => Promise.resolve(held),
  }
  return { clipboard, written }
}

/** Rect records are Float32, so colors come back with round-off. */
export function expectColor(
  got: ArrayLike<number>,
  want: readonly number[],
): void {
  expect(got.length).toBe(4)
  for (let i = 0; i < 4; i++) expect(got[i]).toBeCloseTo(want[i], 5)
}
