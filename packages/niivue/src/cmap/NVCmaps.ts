import { log } from '@/logger'
import { DRAW_DEFAULTS } from '@/NVConstants'
import type { ColorMap, LUT } from '@/NVTypes'
import { type ColorTable, MAX_LABEL_IDS } from './colorTable'
import { lutModules } from './luts/_registry'

export function makeLut(
  Rs: number[],
  Gs: number[],
  Bs: number[],
  As: number[],
  Is: number[],
): Uint8ClampedArray {
  const lut = new Uint8ClampedArray(256 * 4)
  for (let i = 0; i < Is.length - 1; i++) {
    const idxLo = Is[i] as number
    const idxHi = Is[i + 1] as number
    const idxRng = idxHi - idxLo
    let k = idxLo * 4
    for (let j = idxLo; j <= idxHi; j++) {
      const f = (j - idxLo) / idxRng
      const rLo = Rs[i] as number
      const rHi = Rs[i + 1] as number
      const gLo = Gs[i] as number
      const gHi = Gs[i + 1] as number
      const bLo = Bs[i] as number
      const bHi = Bs[i + 1] as number
      const aLo = As[i] as number
      const aHi = As[i + 1] as number
      lut[k++] = Math.round(rLo + f * (rHi - rLo))
      lut[k++] = Math.round(gLo + f * (gHi - gLo))
      lut[k++] = Math.round(bLo + f * (bHi - bLo))
      lut[k++] = Math.round(aLo + f * (aHi - aLo))
    }
  }
  return lut
}

// A loop, not Math.min(...ids): a generated palette can hold millions of IDs,
// past the argument limit of a spread call.
function idSpan(ids: ArrayLike<number>): [number, number] {
  let lo = Infinity
  let hi = -Infinity
  for (let k = 0; k < ids.length; k++) {
    if (ids[k] < lo) lo = ids[k]
    if (ids[k] > hi) hi = ids[k]
  }
  return [lo, hi]
}

export function makeLabelLut(
  cm: ColorMap,
  alphaFill = 255,
  maxIdx = Infinity,
): LUT {
  if (!cm.R || !cm.G || !cm.B) {
    throw new Error(`Invalid colormap table`)
  }
  const nLabels = cm.R.length
  const idxs = cm.I ?? [...Array(nLabels).keys()]
  let hasInvalid = false
  for (let i = 0; i < idxs.length; i++) {
    if (idxs[i] > maxIdx) {
      hasInvalid = true
      idxs[i] = maxIdx
    }
  }
  if (hasInvalid) {
    log.warn('Some colormap indices clamped to match label range.')
  }
  if (
    nLabels !== cm.G.length ||
    nLabels !== cm.B.length ||
    nLabels !== idxs.length
  ) {
    throw new Error(`colormap does not make sense`)
  }
  let As = new Uint8ClampedArray(nLabels).fill(alphaFill)
  // Make index-0 (background) transparent if present in the index array
  const zeroPos = idxs.indexOf(0)
  if (zeroPos >= 0) {
    As[zeroPos] = 0
  }
  if (cm.A !== undefined) {
    As = Uint8ClampedArray.from(cm.A)
  }
  const [mnIdx, mxIdx] = idSpan(idxs)
  const nLabelsDense = mxIdx - mnIdx + 1
  const lut = new Uint8ClampedArray(nLabelsDense * 4).fill(0)
  for (let i = 0; i < nLabels; i++) {
    let k = (idxs[i] - mnIdx) * 4
    lut[k++] = cm.R[i]
    lut[k++] = cm.G[i]
    lut[k++] = cm.B[i]
    lut[k++] = As[i]
  }
  const cmap: LUT = {
    lut,
    min: mnIdx,
    max: mxIdx,
  }
  if (cm.labels) {
    const nL = cm.labels.length
    // One name per entry goes by ID: entries can come in any order.
    if (nL === nLabels) {
      cmap.labels = Array(nLabelsDense).fill('?')
      for (let i = 0; i < nLabels; i++) {
        cmap.labels[idxs[i] - mnIdx] = cm.labels[i]
      }
    } else if (nL === nLabelsDense) {
      // Copy to decouple the returned LUT from the caller's array; callers
      // that mutate their input should not mutate the cached LUT.
      cmap.labels = cm.labels.slice()
    }
  }
  return cmap
}

/* --------------- JSON LUTs (listed in ./luts/_registry.ts) --------------- */
export type LutDef = {
  R: number[]
  G: number[]
  B: number[]
  A: number[]
  I: number[]
  labels?: string[]
  codes?: string[]
  // Suggested display window, e.g. the Hounsfield range a CT colormap targets.
  min?: number
  max?: number
} & Pick<ColorMap, (typeof CINEMATIC_KEYS)[number]>

// Optional cinematic transfer-function and label-material keys that
// addColormap keeps (see ColorMap). Deep-copied so later edits to the
// caller's object do not reach the registry.
const CINEMATIC_KEYS = [
  'E',
  'S',
  'gradient',
  'gMax',
  'shininess',
  'labelBlend',
  'lo',
  'hi',
  'surface',
  'normalize',
] as const
let _lutIndex: Map<string, LutDef> | null = null
// draw.json as loaded, kept when a document re-registers 'Draw'.
let _bundledDraw: LutDef

function buildLutIndex(): Map<string, LutDef> {
  if (_lutIndex) return _lutIndex
  const map = new Map<string, LutDef>()
  const modules: Record<string, Record<string, unknown>> = lutModules
  for (const path in modules) {
    // module is the parsed JSON object
    const mod = modules[path]
    // derive a friendly name from filename: './cividis.json' -> 'Cividis'
    const base = path.replace(/^.*\/([^/]+)\.json$/i, '$1')
    const name = canonicalName(base)
    // Guard: expect R,G,B,A,I arrays of numbers
    if (
      mod &&
      Array.isArray(mod.R) &&
      Array.isArray(mod.G) &&
      Array.isArray(mod.B) &&
      Array.isArray(mod.I)
    ) {
      const entry: LutDef = {
        R: (mod.R as number[]).map(Number),
        G: (mod.G as number[]).map(Number),
        B: (mod.B as number[]).map(Number),
        A: Array.isArray(mod.A)
          ? (mod.A as number[]).map(Number)
          : new Array((mod.I as number[]).length).fill(255),
        I: (mod.I as number[]).map(Number),
      }
      if (Array.isArray(mod.labels)) {
        entry.labels = (mod.labels as string[]).slice()
      }
      if (Array.isArray(mod.codes))
        entry.codes = (mod.codes as string[]).slice()
      // Bundled label tables may carry cinematic materials, as addColormap keeps them.
      for (const key of CINEMATIC_KEYS)
        if (mod[key] !== undefined)
          Object.assign(entry, { [key]: structuredClone(mod[key]) })
      applyWindow(entry, mod)
      map.set(name, entry)
    } else {
      // skip malformed JSON but keep dev-visible warning
      log.warn(`Skipping LUT ${path}: expected { R,G,B,I } arrays`)
    }
  }

  // `Random` is generated rather than read from JSON: labelLutFor() extends it
  // over a volume's full ID range. This 0..255 entry is what lists, drawings
  // and lookups see.
  map.set('Random', randomLabels(0, 255))
  _bundledDraw = map.get('Draw') as LutDef
  _lutIndex = map
  return _lutIndex
}

/** A colormap is a label table when it carries a `labels` array (even empty). */
export type ColormapKind = 'continuous' | 'label'

type HiddenLabelSource = {
  colormapLabel?: LUT | null
  hiddenLabels?: number[]
  selectedLabels?: number[]
}

/** Alpha scale of labels outside a non-empty `selectedLabels`. */
const UNSELECTED_ALPHA = 0.25

/**
 * Alpha (0..255) of label IDs outside a volume's or layer's table: the
 * generated palette still colours them ({@link idColor}). 0 for a fixed table,
 * a file's own included, even when it goes by the generated palette's name.
 */
export function offTableAlpha(
  vol: HiddenLabelSource & { colormap?: string; _labelTable?: ColorTable },
): number {
  if (!vol.colormapLabel || !isGeneratedLabelColormap(vol.colormap)) return 0
  if (vol._labelTable && vol.colormapLabel === fileLabelLut(vol._labelTable))
    return 0
  return vol.selectedLabels?.length ? Math.round(255 * UNSELECTED_ALPHA) : 255
}

const _shownLabelLuts = new WeakMap<
  HiddenLabelSource,
  { source: LUT; key: string; shown: LUT }
>()

/**
 * The label LUT the GPU draws: `colormapLabel` with each `hiddenLabels` value
 * made transparent (alpha 0, RGB kept) and, when `selectedLabels` is non-empty,
 * every unselected label at a quarter alpha. Memoized per volume, so the result is
 * a new object only when the LUT, hidden or selected set changes: the orient caches
 * and `chunkedDisplayKey` key on its identity and re-upload exactly then.
 */
export function shownLabelLut(vol: HiddenLabelSource): LUT | null {
  const source = vol.colormapLabel ?? null
  const hidden = vol.hiddenLabels ?? []
  const selected = vol.selectedLabels ?? []
  if (!source || (!hidden.length && !selected.length)) return source
  const key = `${hidden.join(',')}|${selected.join(',')}`
  const hit = _shownLabelLuts.get(vol)
  if (hit?.source === source && hit.key === key) return hit.shown
  const lut = source.lut.slice()
  const min = source.min ?? 0
  const row = (value: number): number => {
    const i = value - min
    return Number.isInteger(i) && i >= 0 && i * 4 < lut.length ? i * 4 + 3 : -1
  }
  if (selected.length) {
    const keep = selected.map(row).filter((a) => a >= 0)
    const kept = keep.map((a) => lut[a])
    for (let a = 3; a < lut.length; a += 4)
      lut[a] = Math.round(lut[a] * UNSELECTED_ALPHA)
    keep.forEach((a, k) => {
      lut[a] = kept[k]
    })
  }
  for (const value of hidden) {
    const a = row(value)
    if (a >= 0) lut[a] = 0
  }
  const shown = { ...source, lut }
  _shownLabelLuts.set(vol, { source, key, shown })
  return shown
}

/**
 * Registered colormap names, sorted. Both kinds unless `kind` narrows the list.
 */
export function colormapNames(kind?: ColormapKind): string[] {
  const map = buildLutIndex()
  return Array.from(map.entries())
    .filter(([, def]) => !kind || kindOf(def) === kind)
    .map(([name]) => name)
    .sort()
}

function kindOf(def: LutDef): ColormapKind {
  return Array.isArray(def.labels) ? 'label' : 'continuous'
}

/** Whether `name` resolves to a label colormap. Unknown names are not. */
export function isLabelColormap(name?: string): boolean {
  if (!name) return false
  const def = definition(canonicalName(name))
  return !!def && kindOf(def) === 'label'
}

function canonicalName(name: string): string {
  return name.charAt(0).toUpperCase() + name.slice(1)
}

/** Copy a valid display window (`min < max`) onto a LUT entry; min === max means no window. */
function applyWindow(
  entry: LutDef,
  src: { min?: unknown; max?: unknown },
): void {
  if (
    typeof src.min === 'number' &&
    typeof src.max === 'number' &&
    src.min < src.max
  ) {
    entry.min = src.min
    entry.max = src.max
  }
}

/**
 * Colour for a label ID in the generated `Random` palette: a 32-bit integer
 * hash, so the same ID gets the same colour in every volume and session.
 * Channels stay in 64..255 so no label reads as background black. The orient
 * shaders repeat it.
 */
export function idColor(id: number): [number, number, number] {
  // The shaders hold IDs as floats: UINT32_MAX rounds past 32 bits.
  const bounded = Math.max(-2147483648, Math.min(id, 4294967040))
  let h = Math.imul(bounded ^ 0x9e3779b9, 0x85ebca6b)
  h ^= h >>> 13
  h = Math.imul(h, 0xc2b2ae35)
  h ^= h >>> 16
  return [
    64 + ((h & 0xff) % 192),
    64 + (((h >>> 8) & 0xff) % 192),
    64 + (((h >>> 16) & 0xff) % 192),
  ]
}

/** The generated palette over IDs lo..hi; ID 0 is transparent. */
function randomLabels(lo: number, hi: number): LutDef {
  const I: number[] = []
  const R: number[] = []
  const G: number[] = []
  const B: number[] = []
  const A: number[] = []
  for (let id = lo; id <= hi; id++) {
    const [r, g, b] = idColor(id)
    I.push(id)
    R.push(r)
    G.push(g)
    B.push(b)
    A.push(id === 0 ? 0 : 255)
  }
  return { R, G, B, A, I, labels: [] }
}

/**
 * Whether `name` resolves to the generated `Random` palette (not a table a
 * caller registered under that name), whose LUT is sized to a value range.
 */
export function isGeneratedLabelColormap(name?: string): boolean {
  if (!name) return false
  const canonical = canonicalName(name)
  return canonical === 'Random' && !_revisions.has(canonical)
}

/**
 * The label LUT a volume shows for colormap `name`, or null when `name` is
 * continuous (or unknown). `range` is the volume's value range: the generated
 * `Random` palette spans it, and at least IDs 0..255, so every ID in the
 * volume (and any a segmentation adds up to 255) gets a colour, while a table
 * colormap is used as defined.
 */
export function labelLutFor(
  name: string | undefined,
  range: [number, number] = [0, 255],
): LUT | null {
  if (!name) return null
  const canonical = canonicalName(name)
  const def = definition(canonical)
  if (!def || kindOf(def) !== 'label') return null
  if (isGeneratedLabelColormap(canonical)) {
    // A non-finite end (an all-NaN frame, an infinite fill value) is ignored.
    const finite = (v: number) => (Number.isFinite(v) ? v : 0)
    let lo = Math.floor(Math.min(finite(range[0]), 0))
    let hi = Math.ceil(Math.max(finite(range[1]), 255))
    if (hi - lo + 1 > MAX_LABEL_IDS) {
      log.warn(
        `Random: label range ${lo}..${hi} exceeds ${MAX_LABEL_IDS} IDs; IDs outside the kept span cannot be hidden or selected one by one.`,
      )
      // Drop the far negative IDs first (often a fill value), then the high
      // ones, so 0..255 always keeps its colours.
      lo = Math.max(lo, hi - MAX_LABEL_IDS + 1)
      if (lo > 0) [lo, hi] = [0, MAX_LABEL_IDS - 1]
    }
    return makeLabelLut(randomLabels(lo, hi) as unknown as ColorMap)
  }
  return makeLabelLut(def as unknown as ColorMap)
}

/**
 * The finite value range of `img` in calibrated units (`slope`/`inter`, a
 * missing slope meaning 1), or null when it holds no finite voxel. What the
 * generated label palette grows to.
 */
export function finiteLabelRange(
  img: ArrayLike<number>,
  slope: number,
  inter: number,
): [number, number] | null {
  let lo = Number.POSITIVE_INFINITY
  let hi = Number.NEGATIVE_INFINITY
  for (let i = 0; i < img.length; i++) {
    const v = img[i]
    if (!Number.isFinite(v)) continue
    if (v < lo) lo = v
    if (v > hi) hi = v
  }
  if (lo > hi) return null
  const m = slope || 1
  const b = inter || 0
  return m < 0 ? [hi * m + b, lo * m + b] : [lo * m + b, hi * m + b]
}

const _fileLuts = new WeakMap<ColorTable, LUT>()

/** The label LUT of a table a volume file carries; the same object every time. */
export function fileLabelLut(table: ColorTable): LUT {
  let lut = _fileLuts.get(table)
  if (!lut) {
    const { I, R, G, B, T, labels } = table
    // samseg writes 255 (invisible) for most structures, so a full transparency
    // means none was set. Background never covers the volume below.
    const A =
      table.A ?? T.map((t, k) => (I[k] === 0 ? 0 : t === 255 ? 255 : 255 - t))
    lut = makeLabelLut({ I, R, G, B, A, labels })
    _fileLuts.set(table, lut)
  }
  return lut
}

/** Whether every calibrated value of `img` is one of `ids`. */
export function hasEveryId(
  ids: readonly number[],
  img: ArrayLike<number>,
  slope: number,
  inter: number,
): boolean {
  const listed = new Uint8Array(Math.max(0, idSpan(ids)[1]) + 1)
  for (const id of ids) listed[id] = 1
  const m = slope || 1
  const b = inter || 0
  // A fraction, a negative or an ID past the end reads undefined.
  if (m === 1 && b === 0) {
    for (let i = 0; i < img.length; i++) if (!listed[img[i]]) return false
  } else {
    // Rounded as the legend does: a float32 slope is rarely exact.
    for (let i = 0; i < img.length; i++)
      if (!listed[Math.round(img[i] * m + b)]) return false
  }
  return true
}

/**
 * The generated palette's `lut` widened to cover `range` (it never shrinks),
 * or null when it already covers it or `name` is not the generated palette:
 * a table colormap colours the IDs it defines.
 */
export function grownLabelLut(
  name: string | undefined,
  lut: LUT | null | undefined,
  range: [number, number],
): LUT | null {
  if (!lut || !isGeneratedLabelColormap(name)) return null
  const min = lut.min ?? 0
  const max = lut.max ?? 0
  // A capped palette already spans as many IDs as it can.
  if (max - min + 1 >= MAX_LABEL_IDS) return null
  const [lo, hi] = range
  if (!(lo < min || hi > max)) return null
  return labelLutFor(name, [Math.min(lo, min), Math.max(hi, max)])
}

/**
 * Definitions of colormaps registered at runtime (`addColormap`), keyed by
 * canonical name. Built-in colormaps are not included: a saved document names
 * those and embeds these.
 */
export function customColormaps(): Record<string, ColorMap> {
  const map = buildLutIndex()
  // fromEntries defines own keys, so a name like `__proto__` survives.
  return Object.fromEntries(
    [..._revisions.keys()].map((name) => [name, map.get(name) as ColorMap]),
  )
}

/**
 * Register a colormap at runtime so it becomes visible to `lutrgba8()`,
 * `lookupColorMap()`, and `colormapNames()`. Names are canonicalized to
 * match the auto-discovered luts (first letter uppercased). Re-registering
 * an existing name replaces the entry and changes its {@link colormapKey}, so
 * cached colormap textures are rebuilt on the next update. `A` and `I` are derived when absent
 * (A defaults to opaque; I distributes stops evenly across 0..255 so the
 * LUT fills the full range instead of collapsing to the first N slots).
 *
 * A `labels` array (empty is fine) makes it a label table: `I` then defaults
 * to 0..n-1 and a single entry is allowed. `min`/`max` (min < max), `codes`
 * and the cinematic keys (CINEMATIC_KEYS) are kept.
 *
 * @returns The canonical name under which the colormap was stored, so
 *   callers can emit events or round-trip the value without re-applying
 *   the same casing rule.
 * @throws If `R`/`G`/`B` are empty, a single stop, or if any caller-
 *   supplied `A`/`I` disagree in length, or a label table's `I` holds a
 *   non-integer ID.
 */
export function addColormap(
  name: string,
  cmap: Pick<ColorMap, 'R' | 'G' | 'B'> &
    Partial<Omit<ColorMap, 'R' | 'G' | 'B'>>,
): string {
  const entry = colormapEntry(name, cmap)
  const canonical = canonicalName(name)
  buildLutIndex().set(canonical, entry)
  _revisions.set(canonical, (_revisions.get(canonical) ?? 0) + 1)
  return canonical
}

// Definitions only a loading document sees; no list or saved document has them.
const _aliases = new Map<string, LutDef>()
let _aliasCount = 0

function definition(name: string): LutDef | undefined {
  return _aliases.get(name) ?? buildLutIndex().get(name)
}

/**
 * Private names for a loading document's colormaps, so its items can resolve
 * them before it replaces the scene without other viewers seeing them.
 */
export function aliasColormaps(colormaps: Record<string, ColorMap>): {
  alias: (name: string) => string
  unalias: (name: string) => string
  release: () => void
} {
  const prefix = `\0${++_aliasCount} `
  const defs = new Map(
    Object.entries(colormaps).map(([name, cmap]) => [
      canonicalName(name),
      colormapEntry(name, cmap),
    ]),
  )
  const used = new Set<string>()
  return {
    alias: (name) => {
      const def = defs.get(canonicalName(name))
      if (!def) return name
      _aliases.set(prefix + name, def)
      used.add(prefix + name)
      return prefix + name
    },
    unalias: (name) =>
      name.startsWith(prefix) ? name.slice(prefix.length) : name,
    release: () => {
      for (const name of used) _aliases.delete(name)
    },
  }
}

/** `addColormap`'s checks and stored entry, without registering it. */
export function colormapEntry(
  name: string,
  cmap: Pick<ColorMap, 'R' | 'G' | 'B'> &
    Partial<Omit<ColorMap, 'R' | 'G' | 'B'>>,
): LutDef {
  const R = cmap.R.map(Number)
  const G = cmap.G.map(Number)
  const B = cmap.B.map(Number)
  const isLabel = Array.isArray(cmap.labels)
  // A ramp needs two stops to interpolate between; a label table may hold one.
  if (
    R.length < (isLabel ? 1 : 2) ||
    G.length !== R.length ||
    B.length !== R.length
  ) {
    throw new Error(
      `addColormap('${name}'): R, G, B must all be the same length and have at least ${isLabel ? 1 : 2} entries`,
    )
  }
  const I = Array.isArray(cmap.I)
    ? cmap.I.map(Number)
    : isLabel
      ? R.map((_, i) => i)
      : // Distribute N stops evenly over [0..255] so a 3-stop R/G/B-only cmap
        // spans the full LUT instead of leaving 253 pixels transparent.
        R.map((_, i) => Math.round((i * 255) / (R.length - 1)))
  if (I.length !== R.length) {
    throw new Error(
      `addColormap('${name}'): I length (${I.length}) must equal R length (${R.length})`,
    )
  }
  // A label table's ID 0 is background, transparent as in every shipped table.
  const A = Array.isArray(cmap.A)
    ? cmap.A.map(Number)
    : I.map((i) => (isLabel && i === 0 ? 0 : 255))
  if (A.length !== I.length) {
    throw new Error(
      `addColormap('${name}'): A length (${A.length}) must equal I length (${I.length})`,
    )
  }
  // A label LUT is dense over min..max, so a few entries could ask for GBs.
  if (isLabel) {
    // makeLabelLut indexes a typed array by ID, so a fractional ID throws
    // later; a NaN ID is skipped, as the span check below allows.
    if (I.some((i) => Number.isFinite(i) && !Number.isInteger(i)))
      throw new Error(`addColormap('${name}'): label IDs in I must be integers`)
    const [lo, hi] = idSpan(I)
    // Negated so an all-NaN `I` (lo > hi) is rejected too.
    if (!(hi - lo + 1 <= MAX_LABEL_IDS && hi >= lo))
      throw new Error(
        `addColormap('${name}'): label IDs ${lo}..${hi} span more than ${MAX_LABEL_IDS}`,
      )
  }
  const entry: LutDef = { R, G, B, A, I }
  if (Array.isArray(cmap.labels)) entry.labels = cmap.labels.slice()
  if (Array.isArray(cmap.codes)) entry.codes = cmap.codes.slice()
  applyWindow(entry, cmap)
  for (const key of CINEMATIC_KEYS) {
    if (cmap[key] !== undefined) {
      Object.assign(entry, { [key]: structuredClone(cmap[key]) })
    }
  }
  return entry
}

// How many times each canonical name has been (re)registered by addColormap.
const _revisions = new Map<string, number>()

/**
 * A cache key for the colormap a name currently resolves to: the name plus how
 * many times `addColormap` has registered it. Caches of colormap textures key
 * on this rather than the bare name, so re-registering a name with new colors
 * invalidates them. `undefined` (no colormap) gives `''`.
 */
export function colormapKey(name?: string): string {
  if (!name) return ''
  return `${name}#${_revisions.get(canonicalName(name)) ?? 0}`
}

// The default drawing colormap is always usable: shadowed by a table a
// drawing cannot use, it shows the bundled one (drawingColorMap).
const DEFAULT_DRAW = canonicalName(DRAW_DEFAULTS.colormap)

/** Whether a drawing can use `name`: the default, or a label colormap with IDs in 0..255 (see drawingDef). */
export function isDrawingColormap(name: string): boolean {
  const canonical = canonicalName(name)
  const def = buildLutIndex().get(canonical)
  return canonical === DEFAULT_DRAW || (!!def && !!drawingDef(def))
}

/**
 * The table a drawing set to `name` shows: `name`'s when a drawing can use it,
 * else the bundled Draw table (the default, shadowed by another kind).
 */
export function drawingColorMap(name: string): ColorMap {
  const def = buildLutIndex().get(canonicalName(name))
  return ((def && drawingDef(def)) ?? _bundledDraw) as unknown as ColorMap
}

/**
 * The part of a label table a drawing (an 8-bit bitmap) can show: the table
 * itself when its IDs are 0..255, else its entries with those IDs, so
 * FreeSurfer's table (cortical IDs in the 1000s) still draws its subcortical
 * labels. Null for a continuous table, negative IDs, or no nonzero ID left.
 */
const _drawingDefs = new WeakMap<LutDef, LutDef | null>()
function drawingDef(def: LutDef): LutDef | null {
  if (kindOf(def) !== 'label' || def.I.some((i) => i < 0)) return null
  if (def.I.every((i) => i <= 255)) return def
  let cut = _drawingDefs.get(def)
  if (cut === undefined) {
    const keep = def.I.map((i) => i <= 255)
    const n = def.I.length
    cut = { ...def }
    for (const [k, v] of Object.entries(def))
      if (Array.isArray(v) && v.length === n)
        (cut as Record<string, unknown>)[k] = v.filter((_, j) => keep[j])
    if (!cut.I.some((i) => i > 0)) cut = null
    _drawingDefs.set(def, cut)
  }
  return cut
}

/** Label colormaps a drawing can use: its bitmap holds IDs 0..255. */
export function drawingColormapNames(): string[] {
  const map = buildLutIndex()
  return Array.from(map.entries())
    .filter(([name, def]) => name === DEFAULT_DRAW || !!drawingDef(def))
    .map(([name]) => name)
    .sort()
}

export function lookupColorMap(name: string): ColorMap | null {
  const def = definition(canonicalName(name))
  if (!def) return null
  return def as unknown as ColorMap
}

/**
 * CT colormaps are designed for one Hounsfield window (ct_kidneys is 114..302),
 * stored as min/max in the LUT. Setting such a colormap fills whichever of
 * calMin/calMax is not given from that window; a given bound always wins, and
 * a non-finite one (NaN, or null from JSON) stays, meaning the image's own
 * default (`resolveDefaultWindow`).
 */
export function withColormapWindow<
  T extends { colormap?: string; calMin?: number; calMax?: number },
>(opts: T): T {
  if (
    opts.colormap === undefined ||
    (opts.calMin !== undefined && opts.calMax !== undefined)
  )
    return opts
  const window = colormapWindow(opts.colormap)
  if (!window) return opts
  return {
    ...opts,
    calMin: opts.calMin === undefined ? window[0] : opts.calMin,
    calMax: opts.calMax === undefined ? window[1] : opts.calMax,
  }
}

/** The display window a colormap brings (the `ct_*` maps), or null. */
export function colormapWindow(name: string): [number, number] | null {
  const lut = lookupColorMap(name)
  return lut?.min === undefined || lut.max === undefined
    ? null
    : [lut.min, lut.max]
}

/** A non-finite (or null) calMin/calMax means the image's default (robust) window. */
export function resolveDefaultWindow(vol: {
  calMin: number
  calMax: number
  robustMin: number
  robustMax: number
}): void {
  if (!Number.isFinite(vol.calMin)) vol.calMin = vol.robustMin
  if (!Number.isFinite(vol.calMax)) vol.calMax = vol.robustMax
}

/**
 * Reverse the colors of a 256-entry RGBA LUT, so the hue that was at the top of
 * the range moves to the bottom. Returns a new array; the input is untouched.
 *
 * Alpha stays at its own index rather than travelling with its color. The
 * shaders lean on a colormap being transparent at index 0 to hide voxels below
 * `calMin`, so carrying a ramped alpha to the other end would paint the whole
 * volume opaque the moment a statistical overlay was inverted.
 */
export function invertLut(lut: Uint8ClampedArray): Uint8ClampedArray {
  const n = Math.floor(lut.length / 4)
  const out = new Uint8ClampedArray(lut.length)
  for (let i = 0; i < n; i++) {
    const src = (n - 1 - i) * 4
    const dst = i * 4
    out[dst] = lut[src]
    out[dst + 1] = lut[src + 1]
    out[dst + 2] = lut[src + 2]
    out[dst + 3] = lut[dst + 3]
  }
  return out
}

/**
 * A colormap as 256 RGBA entries (1024 bytes), a new array each call. Entry 0
 * is normally transparent. An unknown name warns and gives Gray.
 */
export function lutrgba8(lutName?: string, invert = false): Uint8ClampedArray {
  const lut = buildLutRgba8(lutName)
  return invert ? invertLut(lut) : lut
}

function buildLutRgba8(lutName?: string): Uint8ClampedArray {
  if (!lutName) {
    // unknown -> gray fallback
    return makeLut([0, 255], [0, 255], [0, 255], [0, 128], [0, 255])
  }
  const canonical = canonicalName(lutName)
  const def = definition(canonical)
  if (!def) {
    if (canonical !== 'Gray') {
      log.warn(`Unknown colormap "${lutName}", using Gray fallback`)
    }
    return makeLut([0, 255], [0, 255], [0, 255], [0, 128], [0, 255])
  }
  // Build LUT (ensure arrays are the expected length)
  const { R, G, B, A, I } = def
  // Ensure A and I are present; makeLut expects As and Is to match lengths
  const As = A && A.length === I.length ? A : new Array(I.length).fill(255)
  return makeLut(R, G, B, As, I)
}
