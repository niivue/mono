/**
 * Emit api.generated.json from NVControlBase TypeScript source.
 *
 * Walks `packages/niivue/src/NVControlBase.ts`, classifies every public
 * member, and produces a structured JSON descriptor that downstream
 * emitters (Python wrapper, JS shim) consume. Anything we can't translate
 * cleanly lands in the `skipped` section with a reason. Those become
 * either hand-written code or future codegen improvements.
 *
 * The JSON file is checked in. Reviews of niivue API changes show up as
 * diffs in api.generated.json; downstream emitters re-run automatically.
 */
import * as path from 'node:path'
import * as url from 'node:url'
import {
  type ClassDeclaration,
  type GetAccessorDeclaration,
  type JSDocableNode,
  type MethodDeclaration,
  Node,
  Project,
  type SetAccessorDeclaration,
  SyntaxKind,
  type Type,
} from 'ts-morph'
import {
  COLORMAP_TYPE,
  DRAG_MODE,
  MULTIPLANAR_TYPE,
  SHOW_RENDER,
  SLICE_TYPE,
} from '../../niivue/src/NVConstants'

const __dirname = path.dirname(url.fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '../../..')
const niivueRoot = path.join(repoRoot, 'packages/niivue')
const niivueSrc = path.join(niivueRoot, 'src')

// Number-valued NiiVue constants to give Python names.
const PY_ENUMS = {
  ColormapType: COLORMAP_TYPE,
  DragMode: DRAG_MODE,
  MultiplanarType: MULTIPLANAR_TYPE,
  ShowRender: SHOW_RENDER,
  SliceType: SLICE_TYPE,
}

// JS members inherited from EventTarget / overridden on the class. Python
// uses traitlet observers (`widget.observe(...)`), not addEventListener,
// so these have no Python analogue.
const EVENTTARGET_ALLOWLIST = new Set([
  'addEventListener',
  'removeEventListener',
  'dispatchEvent',
  'emit',
])

// Methods that take or return non-JSON-serializable values (DOM handles,
// JS callbacks, objects with prototype methods, etc.) and therefore cannot
// be invoked or consumed from Python through the command channel.
const NON_SERIALIZABLE_METHODS = new Map<string, string>([
  [
    'cancelDrawingLoad',
    'cannot preempt: the widget command queue runs it after the load_drawing it would cancel',
  ],
  [
    'setFont',
    'argument is not JSON-serializable (NVFontData.metrics holds a Map of glyphs); use set_font_from_url',
  ],
  [
    'attachToCanvas',
    'arguments are not JSON-serializable (DOM handle or JS object)',
  ],
  [
    'loadFiles',
    'argument is not JSON-serializable (browser File objects; use add_volume / add_mesh with a URL or bytes)',
  ],
  [
    'copyToClipboard',
    'needs a user gesture in the page (Cmd/Ctrl+C over the canvas)',
  ],
  [
    'pasteFromClipboard',
    'argument is not JSON-serializable (browser File objects) and the clipboard read needs a user gesture',
  ],
  [
    'getScreenTiles',
    'return value is not JSON-serializable (SliceTile geometry is gl-matrix Float32Array data; use hitTest, mmToCanvas and canvasToMM instead)',
  ],
  [
    'getCanvasImage',
    'return value is not JSON-serializable (browser ImageData; use save_bitmap)',
  ],
  [
    'prepareVolume',
    'return value is not JSON-serializable (a live NVImage for addVolume to take; use add_volume)',
  ],
  [
    'createExtensionContext',
    'return value is not JSON-serializable (JS extension context handle)',
  ],
  [
    'registerVolumeTransform',
    'argument is not JSON-serializable (volume transform with JS function hooks)',
  ],
  [
    'registerOverlayRenderer',
    'argument and return value are not JSON-serializable (JS overlay renderer and disposer function)',
  ],
  [
    'unregisterOverlayRenderer',
    'argument is not JSON-serializable (JS overlay renderer)',
  ],
  [
    'useLoader',
    'argument is not JSON-serializable (converter must be a JS function)',
  ],
])

// Kept fire-and-forget in Python: as `async` methods, existing calls without
// `await` would silently do nothing.
const SENT_WITHOUT_REPLY = new Set(['setFrame4D'])

// NiiVue events the JS template silences before forwarding to Python.
// `canvasResize` and `viewAttached` fire at every layout tick during
// mount (tens to hundreds of times per second on cold load); forwarding
// them via `_msg_outbox` floods the WebSocket and disconnects the
// JupyterLab comm. These names are filtered out of `NIIVUE_EVENT_NAMES`
// so `nv.on(...)` rejects subscriptions that would never fire instead
// of accepting them silently. `slicePointerMove` fires on every hover move.
const SKIP_EVENT_FORWARDING = [
  'canvasResize',
  'slicePointerMove',
  'viewAttached',
  'viewDestroyed',
]

// Events of the widget itself, not of NiiVue.
const WIDGET_EVENTS = ['keyDown', 'loadError']

// Commands whose failure is a loadError event in Python.
const LOAD_COMMANDS = [
  'addImage',
  'addMesh',
  'addMeshLayer',
  'addSignal',
  'addVolume',
  'loadDocument',
  'loadDrawing',
  'loadImage',
  'loadMatcap',
  'loadMeshes',
  'loadSignals',
  'loadVolumes',
]

// ============================================================
// Type classifier
// ============================================================

type PyTraitlet =
  | { kind: 'Bool' }
  | { kind: 'Float' }
  | { kind: 'Int' }
  | { kind: 'Unicode' }
  | { kind: 'List'; elem: PyTraitlet; length: number | null }
  | { kind: 'Enum'; values: (string | number)[] }
  | { kind: 'Any' }

type ClassifyResult =
  | { ok: true; traitlet: PyTraitlet; tsText: string }
  | { ok: false; reason: string; tsText: string }

function classifyType(t: Type): ClassifyResult {
  const tsText = shortenType(t.getText())

  // Unwrap `T | undefined` / `T | null`: the optional wrapper is common
  // for "value or unset". Nullability is preserved in the Python emitter
  // via .tag(allow_none=True). Here we just take the non-nullable side.
  if (t.isUnion()) {
    const nonNullish = t
      .getUnionTypes()
      .filter((u) => !u.isUndefined() && !u.isNull())
    if (nonNullish.length === 0) {
      return { ok: false, reason: 'union of only null/undefined', tsText }
    }
    if (nonNullish.length === 1) {
      const onlyType = nonNullish[0]
      if (!onlyType) {
        return { ok: false, reason: 'union with missing type', tsText }
      }
      return classifyType(onlyType)
    }
    // Boolean-literal union (`true | false`, ts widens this from `boolean`)
    if (nonNullish.every((u) => u.isBooleanLiteral())) {
      return { ok: true, traitlet: { kind: 'Bool' }, tsText }
    }
    // String-literal union to Enum
    if (nonNullish.every((u) => u.isStringLiteral())) {
      const values = nonNullish.map((u) => u.getLiteralValueOrThrow() as string)
      return { ok: true, traitlet: { kind: 'Enum', values }, tsText }
    }
    // Number-literal union to Enum
    if (nonNullish.every((u) => u.isNumberLiteral())) {
      const values = nonNullish.map((u) => u.getLiteralValueOrThrow() as number)
      return { ok: true, traitlet: { kind: 'Enum', values }, tsText }
    }
    // Compatible-classification merge (e.g. vec3 = `[number,number,number]
    // | Float32Array` collapses to `List<Float>[3]`).
    const results = nonNullish.map(classifyType)
    if (results.every((r) => r.ok)) {
      let merged: PyTraitlet | null = results[0].traitlet
      for (const r of results.slice(1)) {
        merged = mergeTraitlets(merged, r.traitlet)
        if (!merged) break
      }
      if (merged) return { ok: true, traitlet: merged, tsText }
    }
    return {
      ok: false,
      reason: `unsupported union: ${tsText}`,
      tsText,
    }
  }

  if (t.isBoolean() || t.isBooleanLiteral()) {
    return { ok: true, traitlet: { kind: 'Bool' }, tsText }
  }
  // `unknown` marks app-owned JSON (customData): any JSON value syncs as is.
  if (t.isUnknown()) {
    return { ok: true, traitlet: { kind: 'Any' }, tsText }
  }
  if (t.isNumber() || t.isNumberLiteral()) {
    return { ok: true, traitlet: { kind: 'Float' }, tsText }
  }
  if (t.isString() || t.isStringLiteral()) {
    return { ok: true, traitlet: { kind: 'Unicode' }, tsText }
  }

  // Tuple to fixed-length List
  if (t.isTuple()) {
    const elems = t.getTupleElements()
    if (elems.length === 0) {
      return {
        ok: false,
        reason: 'empty tuple',
        tsText,
      }
    }
    const firstElem = elems[0]
    if (!firstElem) {
      return {
        ok: false,
        reason: 'tuple with missing element type',
        tsText,
      }
    }
    const elemResult = classifyType(firstElem)
    if (!elemResult.ok) return elemResult
    // All elements should match the first (we don't support mixed tuples)
    for (const e of elems.slice(1)) {
      const r = classifyType(e)
      if (!r.ok || !sameTraitlet(r.traitlet, elemResult.traitlet)) {
        return {
          ok: false,
          reason: `mixed-type tuple: ${tsText}`,
          tsText,
        }
      }
    }
    return {
      ok: true,
      traitlet: {
        kind: 'List',
        elem: elemResult.traitlet,
        length: elems.length,
      },
      tsText,
    }
  }

  // Array to variable-length List
  if (t.isArray()) {
    const elem = t.getArrayElementType()
    if (!elem)
      return { ok: false, reason: 'array with no element type', tsText }
    const elemResult = classifyType(elem)
    if (!elemResult.ok) return elemResult
    return {
      ok: true,
      traitlet: { kind: 'List', elem: elemResult.traitlet, length: null },
      tsText,
    }
  }

  // Typed arrays are JSON-serializable as plain number arrays.
  const symbolName = t.getSymbol()?.getName()
  if (symbolName && /^(Int|Uint|Float)\d+(Clamped)?Array$/.test(symbolName)) {
    return {
      ok: true,
      traitlet: { kind: 'List', elem: { kind: 'Float' }, length: null },
      tsText,
    }
  }

  // Structural number-indexed collection (e.g. gl-matrix's IndexedCollection,
  // anything that exposes `[i: number]: number` with a `length` property).
  // Treat as a variable-length number list.
  const numIndex = t.getNumberIndexType()
  if (numIndex && (numIndex.isNumber() || numIndex.isNumberLiteral())) {
    return {
      ok: true,
      traitlet: { kind: 'List', elem: { kind: 'Float' }, length: null },
      tsText,
    }
  }

  // Type-alias resolution: `vec3`, `vec4` etc. show up as nominal here,
  // but their apparent type may be a tuple. Try the apparent type once.
  const apparent = t.getApparentType()
  if (apparent !== t && apparent.isTuple()) {
    return classifyType(apparent)
  }

  return {
    ok: false,
    reason: `non-serializable nominal type: ${tsText}`,
    tsText,
  }
}

/**
 * Merge two traitlet classifications produced by union members. Returns
 * the most-specific traitlet they're both compatible with, or null if
 * they can't be unified. Used so e.g. vec3 (= `[number,number,number] |
 * Float32Array`) collapses into `List<Float>[3]` rather than failing.
 */
function mergeTraitlets(a: PyTraitlet, b: PyTraitlet): PyTraitlet | null {
  if (sameTraitlet(a, b)) return a
  if (a.kind === 'List' && b.kind === 'List') {
    const elem = mergeTraitlets(a.elem, b.elem)
    if (!elem) return null
    // Prefer the specific length over null (variable). If both specify and
    // they disagree, abort.
    let length: number | null
    if (a.length === null) length = b.length
    else if (b.length === null) length = a.length
    else if (a.length === b.length) length = a.length
    else return null
    return { kind: 'List', elem, length }
  }
  return null
}

function sameTraitlet(a: PyTraitlet, b: PyTraitlet): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

function shortenType(t: string): string {
  return t.replace(/import\("[^"]+"\)\./g, '').replace(/\s+/g, ' ')
}

// ============================================================
// Walker
// ============================================================

const project = new Project({
  tsConfigFilePath: path.join(niivueRoot, 'tsconfig.json'),
})

const controlBase = project.getSourceFileOrThrow(
  path.join(niivueSrc, 'NVControlBase.ts'),
)

const cls: ClassDeclaration | undefined = controlBase
  .getClasses()
  .find((c) => c.isDefaultExport())
if (!cls) {
  console.error('Could not find default-exported class in NVControlBase.ts')
  process.exit(1)
}

const className = cls.getName() ?? '<anonymous>'

type PropertyDescriptor = {
  jsName: string
  pyName: string
  tsType: string
  pyTraitlet: PyTraitlet
  hasGetter: boolean
  hasSetter: boolean
  doc: string | null
}

type ParamDescriptor = {
  name: string
  tsType: string
  optional: boolean
  /** Per-parameter description from the corresponding `@param` JSDoc tag. */
  doc: string | null
}

type MethodDescriptor = {
  jsName: string
  pyName: string
  isAsync: boolean
  /**
   * True when the JS method returns a meaningful value to Python
   * (handled via request/response with correlation IDs). False for
   * methods returning void / Promise<void> / Promise<this>, which
   * stay fire-and-forget for the cheap path.
   */
  returnsValue: boolean
  params: ParamDescriptor[]
  returns: string
  /** Method-level JSDoc description (excludes @param / @returns tags). */
  doc: string | null
  /** Description from the `@returns` (or `@return`) tag. */
  returnsDoc: string | null
}

type EventDescriptor = {
  jsName: string
  pyName: string
  detailType: string
  doc: string | null
}

type SkippedItem = {
  jsName: string
  tsType?: string
  reason: string
}

type ApiDescriptor = {
  source: string
  className: string
  properties: PropertyDescriptor[]
  readonlyProperties: PropertyDescriptor[]
  methods: MethodDescriptor[]
  events: EventDescriptor[]
  skipped: {
    properties: SkippedItem[]
    methods: SkippedItem[]
    events: SkippedItem[]
  }
}

const getters = new Map<string, GetAccessorDeclaration>()
const setters = new Map<string, SetAccessorDeclaration>()
const methods: MethodDeclaration[] = []
const skippedMethods: SkippedItem[] = []
const skippedProperties: SkippedItem[] = []
const INTERNAL = '@internal'

for (const member of cls.getMembers()) {
  switch (member.getKind()) {
    case SyntaxKind.GetAccessor: {
      const g = member as GetAccessorDeclaration
      if (g.getScope() === 'private') continue
      if (g.getName().startsWith('_')) continue
      if (isInternal(g)) {
        skippedProperties.push({ jsName: g.getName(), reason: INTERNAL })
        continue
      }
      getters.set(g.getName(), g)
      break
    }
    case SyntaxKind.SetAccessor: {
      const s = member as SetAccessorDeclaration
      if (s.getScope() === 'private') continue
      if (s.getName().startsWith('_')) continue
      if (isInternal(s)) {
        skippedProperties.push({ jsName: s.getName(), reason: INTERNAL })
        continue
      }
      setters.set(s.getName(), s)
      break
    }
    case SyntaxKind.MethodDeclaration: {
      const m = member as MethodDeclaration
      if (m.getScope() === 'private') continue
      if (m.getName().startsWith('_')) continue
      if (EVENTTARGET_ALLOWLIST.has(m.getName())) continue
      if (isInternal(m)) {
        skippedMethods.push({ jsName: m.getName(), reason: INTERNAL })
        continue
      }
      const nonSerializableReason = NON_SERIALIZABLE_METHODS.get(m.getName())
      if (nonSerializableReason) {
        skippedMethods.push({
          jsName: m.getName(),
          reason: nonSerializableReason,
        })
        continue
      }
      methods.push(m)
      break
    }
  }
}

const properties: PropertyDescriptor[] = []
const readonlyProperties: PropertyDescriptor[] = []

// Reactive (paired), read-only, and setter-only (rare; write-only reactive)
for (const name of new Set([...getters.keys(), ...setters.keys()])) {
  const getter = getters.get(name)
  const setter = setters.get(name)
  const tsTypeNode = setter
    ? setter.getParameters()[0]?.getType()
    : getter?.getReturnType()
  if (!tsTypeNode) {
    skippedProperties.push({
      jsName: name,
      reason: 'could not resolve type',
    })
    continue
  }
  const cls = classifyType(tsTypeNode)
  if (!cls.ok) {
    skippedProperties.push({
      jsName: name,
      tsType: cls.tsText,
      reason: cls.reason,
    })
    continue
  }
  const desc: PropertyDescriptor = {
    jsName: name,
    pyName: snakeCase(name),
    tsType: cls.tsText,
    pyTraitlet: cls.traitlet,
    hasGetter: !!getter,
    hasSetter: !!setter,
    // NiiVue documents most accessors on the getter.
    doc: (setter && extractDoc(setter)) ?? (getter ? extractDoc(getter) : null),
  }
  if (setter) properties.push(desc)
  else readonlyProperties.push(desc)
}

// Methods
const methodDescriptors: MethodDescriptor[] = []
for (const m of methods) {
  try {
    const methodDoc = extractMethodDoc(m)
    const params: ParamDescriptor[] = m.getParameters().map((p) => {
      const name = p.getName()
      return {
        name,
        tsType: shortenType(p.getType().getText()),
        optional: p.isOptional() || p.hasInitializer(),
        doc: methodDoc.paramDocs.get(name) ?? null,
      }
    })
    const returnsText = shortenType(m.getReturnType().getText())
    methodDescriptors.push({
      jsName: m.getName(),
      pyName: snakeCase(m.getName()),
      isAsync: m.isAsync(),
      returnsValue:
        !SENT_WITHOUT_REPLY.has(m.getName()) && methodReturnsValue(returnsText),
      params,
      returns: returnsText,
      doc: methodDoc.description,
      returnsDoc: methodDoc.returnsDoc,
    })
  } catch (e) {
    skippedMethods.push({
      jsName: m.getName(),
      reason: String(e),
    })
  }
}

// Events from NVEventMap
const events: EventDescriptor[] = []
const skippedEvents: SkippedItem[] = []
const eventsFile = project
  .getSourceFiles()
  .find((f) => f.getFilePath().endsWith('NVEvents.ts'))
if (eventsFile) {
  const eventMap = eventsFile.getInterface('NVEventMap')
  if (eventMap) {
    for (const p of eventMap.getProperties()) {
      const detailType = shortenType(p.getType().getText())
      events.push({
        jsName: p.getName(),
        pyName: snakeCase(p.getName()),
        detailType,
        doc: extractDoc(p),
      })
    }
  } else {
    skippedEvents.push({
      jsName: '<all>',
      reason: 'NVEventMap interface not found in NVEvents.ts',
    })
  }
} else {
  skippedEvents.push({
    jsName: '<all>',
    reason: 'NVEvents.ts not found',
  })
}

// niivue version from its package.json
const niivuePkg = await Bun.file(path.join(niivueRoot, 'package.json')).json()

// No niivue version stamp: output depends only on the API, so the PR gate
// can diff it against the committed files (#257).
const descriptor: ApiDescriptor = {
  // POSIX separators: path.relative() returns backslashes on Windows, which
  // would dirty the committed generated files on every Windows codegen run.
  source: path
    .relative(repoRoot, controlBase.getFilePath())
    .replace(/\\/g, '/'),
  className,
  properties: properties.sort((a, b) => a.jsName.localeCompare(b.jsName)),
  readonlyProperties: readonlyProperties.sort((a, b) =>
    a.jsName.localeCompare(b.jsName),
  ),
  methods: methodDescriptors.sort((a, b) => a.jsName.localeCompare(b.jsName)),
  events: events.sort((a, b) => a.jsName.localeCompare(b.jsName)),
  skipped: {
    properties: skippedProperties.sort((a, b) =>
      a.jsName.localeCompare(b.jsName),
    ),
    methods: skippedMethods.sort((a, b) => a.jsName.localeCompare(b.jsName)),
    events: skippedEvents.sort((a, b) => a.jsName.localeCompare(b.jsName)),
  },
}

// Write JSON
const outPath = path.join(__dirname, '..', 'api.generated.json')
await Bun.write(outPath, `${JSON.stringify(descriptor, null, 2)}\n`)

// Write Python (_generated.py)
const pythonPath = path.join(
  __dirname,
  '..',
  'src',
  'ipyniivue',
  '_generated.py',
)
await Bun.write(pythonPath, emitPython(descriptor))

// Write the JS shim *source* (small, reviewable, imports niivue from the
// workspace package). Then bundle it into a self-contained widget.js
// because anywidget serves the _esm via a data:/blob: URL that has no
// hierarchical base for relative imports to resolve against.
const staticDir = path.join(__dirname, '..', 'src', 'ipyniivue', 'static')
const jsTemplatePath = path.join(staticDir, '_widget.template.js')
const jsBundledPath = path.join(staticDir, 'widget.js')
await Bun.write(jsTemplatePath, emitJs(descriptor))

const buildResult = await Bun.build({
  entrypoints: [jsTemplatePath],
  target: 'browser',
  format: 'esm',
  // Every viewer is sent its own copy.
  minify: true,
})
if (!buildResult.success) {
  for (const log of buildResult.logs) console.error(log)
  console.error('Bun.build failed bundling widget.js')
  process.exit(1)
}
const bundledBlob = buildResult.outputs[0]
if (!bundledBlob) {
  console.error('Bun.build produced no output')
  process.exit(1)
}
let bundledText = await bundledBlob.text()

// niivue's bundled code references assets via
//   `new URL("assets/X", import.meta.url).href`
// which Vite emits so the URL resolves against the served script path.
// anywidget serves widget.js via a `blob:` URL whose scheme is not
// hierarchical, so `new URL` throws at module init. Inline the assets
// as base64 `data:` URLs at bundle time.
const niivueAssetsDir = path.join(niivueRoot, 'dist', 'assets')
const assetPattern = /new URL\("assets\/([^"]+)", import\.meta\.url\)(\.href)?/g
const referencedAssets = new Set<string>()
for (const m of bundledText.matchAll(assetPattern)) {
  if (m[1]) referencedAssets.add(m[1])
}
const dataUrls = new Map<string, string>()
for (const name of referencedAssets) {
  const filePath = path.join(niivueAssetsDir, name)
  const bytes = await Bun.file(filePath).bytes()
  const mime = mimeForExtension(path.extname(name).toLowerCase())
  const b64 = Buffer.from(bytes).toString('base64')
  dataUrls.set(name, `data:${mime};base64,${b64}`)
}
bundledText = bundledText.replace(assetPattern, (match, name) => {
  const url = dataUrls.get(name)
  return url ? JSON.stringify(url) : match
})
if (bundledText.includes('import.meta.url')) {
  console.error(
    'widget.js still has an asset URL that a blob: module cannot load',
  )
  process.exit(1)
}
bundledText = `${bundledText.replace(/[ \t]+$/gm, '').replace(/\n*$/, '')}\n`

await Bun.write(jsBundledPath, bundledText)

function mimeForExtension(ext: string): string {
  switch (ext) {
    case '.png':
      return 'image/png'
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg'
    case '.gif':
      return 'image/gif'
    case '.webp':
      return 'image/webp'
    case '.svg':
      return 'image/svg+xml'
    default:
      return 'application/octet-stream'
  }
}

// Remove the now-orphaned standalone niivue.js if it exists from an older
// pipeline. It's been folded into widget.js.
const orphanNiivuePath = path.join(staticDir, 'niivue.js')
try {
  await Bun.file(orphanNiivuePath).delete()
} catch {
  // already gone, fine
}

// Summary to stdout
console.log(`# Codegen summary - ${className} @ niivue ${niivuePkg.version}`)
console.log()
console.log(`Wrote ${path.relative(repoRoot, outPath)}`)
console.log()
console.log(
  `Reactive properties: ${descriptor.properties.length}  (skipped ${descriptor.skipped.properties.length})`,
)
console.log(`Read-only properties: ${descriptor.readonlyProperties.length}`)
console.log(
  `Methods: ${descriptor.methods.length}  (skipped ${descriptor.skipped.methods.length})`,
)
console.log(
  `Events: ${descriptor.events.length}  (skipped ${descriptor.skipped.events.length})`,
)

if (descriptor.skipped.properties.length > 0) {
  console.log()
  console.log('## Skipped properties')
  for (const s of descriptor.skipped.properties) {
    console.log(`  ${s.jsName}: ${s.reason}`)
  }
}

if (descriptor.skipped.methods.length > 0) {
  console.log()
  console.log('## Skipped methods')
  for (const s of descriptor.skipped.methods) {
    console.log(`  ${s.jsName}: ${s.reason}`)
  }
}

console.log()
const traitletCounts = new Map<string, number>()
for (const p of descriptor.properties) {
  const k = traitletKindLabel(p.pyTraitlet)
  traitletCounts.set(k, (traitletCounts.get(k) ?? 0) + 1)
}
console.log('## Traitlet histogram')
for (const [k, n] of [...traitletCounts.entries()].sort(
  (a, b) => b[1] - a[1],
)) {
  console.log(`  ${k.padEnd(30)} ${n}`)
}

function traitletKindLabel(t: PyTraitlet): string {
  if (t.kind === 'List') {
    return `List<${traitletKindLabel(t.elem)}>${t.length ? `[${t.length}]` : ''}`
  }
  if (t.kind === 'Enum') return `Enum(${t.values.length} vals)`
  return t.kind
}

function snakeCase(s: string): string {
  // Order matters. Each rule inserts an underscore at one kind of word
  // boundary in CamelCase / PascalCase / mixed-with-digits names.
  return (
    s
      // letter, digits, uppercase: split before digits  (in3D to in_3D)
      .replace(/([a-z])(\d+)(?=[A-Z])/g, '$1_$2')
      // digit, uppercase, lowercase: split before uppercase  (1Sl to 1_Sl)
      .replace(/(\d)([A-Z])(?=[a-z])/g, '$1_$2')
      // uppercase run followed by uppercase+lowercase: split (ABCdef to AB_Cdef)
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
      // standard camel boundary  (aB to a_B)
      .replace(/([a-z])([A-Z])/g, '$1_$2')
      .toLowerCase()
  )
}

function isInternal(node: JSDocableNode): boolean {
  return node
    .getJsDocs()
    .some((d) => d.getTags().some((t) => t.getTagName() === 'internal'))
}

function extractDoc(node: JSDocableNode): string | null {
  const docs = node.getJsDocs()
  if (docs.length === 0) return null
  const text = docs
    .map((d) => d.getDescription().trim())
    .filter(Boolean)
    .join('\n')
    .trim()
  return text || null
}

/**
 * Extract method-level JSDoc plus per-parameter `@param name desc` tags
 * and the `@returns` tag, so the Python emitter can render NumPy-style
 * docstrings with Parameters/Returns blocks. Returns nulls / empty Map
 * when no JSDoc is present.
 */
function extractMethodDoc(node: JSDocableNode): {
  description: string | null
  paramDocs: Map<string, string>
  returnsDoc: string | null
} {
  const description = extractDoc(node)
  const paramDocs = new Map<string, string>()
  let returnsDoc: string | null = null
  for (const doc of node.getJsDocs()) {
    for (const tag of doc.getTags()) {
      const tagName = tag.getTagName()
      // JSDoc convention permits an optional `- ` separator between the
      // name and the description (`@param foo - description`); strip it
      // so the rendered NumPy block reads as plain prose.
      const comment = (tag.getCommentText() ?? '')
        .replace(/^\s*-\s+/, '')
        .trim()
      if (!comment) continue
      if (tagName === 'param' && Node.isJSDocParameterTag(tag)) {
        const name = tag.getName()
        if (name) paramDocs.set(name, comment)
      } else if (tagName === 'returns' || tagName === 'return') {
        returnsDoc = comment
      }
    }
  }
  return { description, paramDocs, returnsDoc }
}

// ============================================================
// Python emitter
// ============================================================

function emitEnums(lines: string[]): void {
  for (const [name, members] of Object.entries(PY_ENUMS)) {
    lines.push(`class ${name}(IntEnum):`)
    for (const [key, value] of Object.entries(members)) {
      // Skip the number-to-name entries of a two-way table.
      if (typeof value === 'number') {
        const member = /[a-z]/.test(key) ? snakeCase(key).toUpperCase() : key
        lines.push(`    ${member} = ${value}`)
      }
    }
    lines.push('', '')
  }
}

function emitPython(api: ApiDescriptor): string {
  const lines: string[] = []
  lines.push('# This file is auto-generated by scripts/codegen.ts.')
  lines.push('# Do not edit by hand; re-run `bunx nx codegen ipyniivue`.')
  lines.push(`# Source: ${api.source}`)
  lines.push('')
  lines.push('# ruff: noqa')
  lines.push('# mypy: ignore-errors')
  lines.push('')
  lines.push('from __future__ import annotations')
  lines.push('')
  lines.push('from enum import IntEnum')
  lines.push('from typing import Any')
  lines.push('')
  lines.push('import anywidget')
  lines.push('import traitlets')
  lines.push('')
  lines.push('')
  lines.push('_UNSET = object()')
  lines.push('_JS_UNDEFINED = {"__ipyniivue_undefined__": True}')
  lines.push('')
  lines.push('')
  lines.push('def _make_args(*values: Any) -> list[Any]:')
  lines.push(
    '    """Build JSON-safe JS call args while preserving omitted optionals."""',
  )
  lines.push('    trimmed = list(values)')
  lines.push('    while trimmed and trimmed[-1] is _UNSET:')
  lines.push('        trimmed.pop()')
  lines.push(
    '    return [_JS_UNDEFINED if value is _UNSET else value for value in trimmed]',
  )
  lines.push('')
  lines.push('')
  lines.push('# Set of event names that JS may dispatch to Python. The')
  lines.push(
    '# hand-written `widget.NiiVue.on()` method validates against this.',
  )
  lines.push(
    '# Events that the JS template intentionally suppresses (high-frequency',
  )
  lines.push(
    '# layout ticks like `canvasResize`) are filtered out so subscribing to',
  )
  lines.push('# them raises instead of silently never firing.')
  lines.push('NIIVUE_EVENT_NAMES: frozenset[str] = frozenset({')
  const skipEvents = new Set(SKIP_EVENT_FORWARDING)
  const eventNames = api.events.map((e) => e.jsName)
  for (const name of [...eventNames, ...WIDGET_EVENTS]) {
    if (!skipEvents.has(name)) lines.push(`    "${name}",`)
  }
  lines.push('})')
  lines.push('')
  lines.push('')
  emitEnums(lines)
  lines.push(`class _GeneratedNiiVue(anywidget.AnyWidget):`)
  lines.push('    """Auto-generated reactive properties and command methods.')
  lines.push('')
  lines.push('    Reactive properties are kept in sync with the JS view via')
  lines.push('    anywidget. Methods send command messages over the same')
  lines.push('    channel. Void-returning methods are fire-and-forget;')
  lines.push('    value-returning methods use request/response correlation')
  lines.push('    and should return small JSON-serializable payloads.')
  lines.push('    """')
  lines.push('')
  lines.push(
    '    # Synthetic inbox for Python-to-JS commands. Python may queue',
  )
  lines.push(
    '    # commands immediately after display(nv), before the browser view',
  )
  lines.push(
    '    # has loaded this widget module and registered msg:custom handlers.',
  )
  lines.push(
    '    # Storing commands as synced state makes that cold-start path',
  )
  lines.push(
    '    # durable; JS processes any unhandled seq values after initialize.',
  )
  lines.push('    _msg_inbox = traitlets.List([]).tag(sync=True)')
  lines.push('')
  lines.push(
    '    # Highest seq from `_msg_inbox` that JS has fully drained. JS sets',
  )
  lines.push(
    '    # this after each inbox-processing pass; Python observes it and',
  )
  lines.push(
    "    # prunes acknowledged items so a session's worth of buffer payloads",
  )
  lines.push('    # does not stay in trait state forever.')
  lines.push('    _msg_inbox_ack = traitlets.Int(0).tag(sync=True)')
  lines.push('')
  lines.push(`    # JS-to-Python messages, as {seq, body} items: \`model.send()\` from JS
    # does not reliably reach \`on_msg\`. A list, since a frontend may merge
    # several state updates into one. JS drops items up to the ack.
    # No echo: ipywidgets would send every reply back to the browser.
    _msg_outbox = traitlets.List([]).tag(sync=True, echo_update=False)
    _msg_outbox_ack = traitlets.Int(0).tag(sync=True)`)
  lines.push('')
  lines.push('    # Reactive properties (read+write, synced)')

  for (const p of api.properties) {
    emitTrait(lines, p, /* readOnly */ false)
  }

  lines.push('')
  lines.push('    # Read-only properties (synced from JS to Python)')
  for (const p of api.readonlyProperties) {
    emitTrait(lines, p, /* readOnly */ true)
  }

  lines.push('')
  lines.push('    # Command methods')
  for (const m of api.methods) {
    emitMethod(lines, m)
  }

  lines.push('')
  return `${lines.join('\n')}\n`
}

function emitTrait(
  lines: string[],
  p: PropertyDescriptor,
  readOnly: boolean,
): void {
  const traitletExpr = formatTraitlet(p.pyTraitlet)
  const helpEsc = p.doc ? pyStringEscape(p.doc) : null
  const tagArgs: string[] = ['sync=True']
  if (readOnly) tagArgs.push('o2py_readonly=True')
  if (helpEsc) {
    lines.push(`    ${p.pyName} = ${traitletExpr}.tag(${tagArgs.join(', ')})`)
    lines.push(`    """${helpEsc}"""`)
  } else {
    lines.push(`    ${p.pyName} = ${traitletExpr}.tag(${tagArgs.join(', ')})`)
  }
}

function formatTraitlet(t: PyTraitlet): string {
  // Every trait defaults to None and allows None. The JS shim seeds real
  // values from NiiVue on first attach, so Python "doesn't know" until
  // then. This avoids placeholder defaults that may violate trait
  // constraints (e.g. an empty list failing minlen=4) and keeps NiiVue
  // as the single source of truth for defaults.
  switch (t.kind) {
    case 'Bool':
      return 'traitlets.Bool(None, allow_none=True)'
    case 'Float':
      return 'traitlets.Float(None, allow_none=True)'
    case 'Int':
      return 'traitlets.Int(None, allow_none=True)'
    case 'Unicode':
      return 'traitlets.Unicode(None, allow_none=True)'
    case 'List': {
      const elem = formatTraitlet(t.elem)
      const args = [`trait=${elem}`, 'default_value=None']
      if (t.length !== null) {
        args.push(`minlen=${t.length}`, `maxlen=${t.length}`)
      }
      args.push('allow_none=True')
      return `traitlets.List(${args.join(', ')})`
    }
    case 'Enum': {
      const values = t.values
        .map((v) => (typeof v === 'string' ? `"${pyStringEscape(v)}"` : `${v}`))
        .join(', ')
      return `traitlets.Enum([${values}], None, allow_none=True)`
    }
    case 'Any':
      return 'traitlets.Any(allow_none=True)'
  }
}

function emitMethod(lines: string[], m: MethodDescriptor): void {
  const params = m.params
  const sig = params
    .map(
      (p) => `${snakeCase(p.name)}${p.optional ? ': Any = _UNSET' : ': Any'}`,
    )
    .join(', ')
  const argsList = params.map((p) => snakeCase(p.name)).join(', ')
  const argsTuple = params.length === 0 ? '[]' : `_make_args(${argsList})`
  const declParams = sig ? `, ${sig}` : ''
  if (m.returnsValue) {
    // Request/response: await the JS round-trip and return whatever
    // shape JSON.stringify left us with. The Python type is `Any`
    // because the JSON descriptor preserves only the raw TS type
    // string; richer translation (TypedDict / pydantic) is future work.
    lines.push(`    async def ${m.pyName}(self${declParams}) -> Any:`)
    emitMethodDocstring(lines, m)
    lines.push(
      `        return await self._request("${m.jsName}", ${argsTuple})`,
    )
  } else {
    // Fire-and-forget. The cheap path for void/Promise<void>/Promise<this>.
    lines.push(`    def ${m.pyName}(self${declParams}) -> None:`)
    emitMethodDocstring(lines, m)
    lines.push(
      `        self.send({"cmd": "${m.jsName}", "args": ${argsTuple}})`,
    )
  }
  lines.push('')
}

/**
 * Emit a NumPy-style docstring for a method. Trigger is "anything is
 * documented": method-level description, any `@param` text, or `@returns`
 * text. Methods with no JSDoc at all stay docstring-less to avoid
 * churning the generated file with type-only stubs.
 */
function emitMethodDocstring(lines: string[], m: MethodDescriptor): void {
  const hasParamDocs = m.params.some((p) => p.doc)
  const hasAnyDoc = !!m.doc || hasParamDocs || !!m.returnsDoc
  if (!hasAnyDoc) return

  const indent = '        '
  const out: string[] = []

  // Summary + extended description from the method-level description.
  // NumPy convention: summary is one line; extended body follows a blank
  // line; further paragraphs are separated by blank lines.
  //
  // JSDoc varies. Some authors wrap a single sentence across hard
  // newlines (no blank line between them); others put a one-line
  // summary then continue the description on the next line. We honor
  // both: the summary is everything up to the first sentence-ending
  // `[.!?]` followed by whitespace, OR up to the first blank line,
  // whichever comes first. Internal newlines inside the summary are
  // collapsed to spaces so it lands on one line in NumPy style.
  const { summary, extended } = splitSummaryAndBody(m.doc ?? '')
  if (summary) out.push(summary)
  const extendedParas = extended
    .split(/\n\s*\n+/)
    .map((p: string) => p.trim())
    .filter(Boolean)
  let firstExtended = true
  for (const p of extendedParas) {
    if (out.length > 0 && firstExtended) out.push('')
    if (!firstExtended) out.push('')
    firstExtended = false
    for (const ln of p.split('\n')) out.push(ln)
  }

  // Parameters block: emit when any param exists, even without per-param
  // text, so the type info (which Python's signature loses to `Any`) is
  // visible to readers.
  if (m.params.length > 0) {
    if (out.length > 0) out.push('')
    out.push('Parameters')
    out.push('----------')
    for (const p of m.params) {
      const py = snakeCase(p.name)
      const ty = p.tsType || 'Any'
      out.push(`${py} : ${ty}`)
      const body = (p.doc ?? '').trim()
      if (body) {
        appendIndentedDocLines(out, body)
      }
    }
  }

  // Returns block: only for value-returning methods. Use the @returns
  // tag if present; otherwise the TS return type with no prose.
  if (m.returnsValue) {
    if (out.length > 0) out.push('')
    out.push('Returns')
    out.push('-------')
    out.push(m.returns || 'Any')
    if (m.returnsDoc) {
      appendIndentedDocLines(out, m.returnsDoc.trim())
    }
  }

  // Render with the method's indentation.
  lines.push(`${indent}"""${pyStringEscape(out[0] ?? '')}`)
  for (const ln of out.slice(1)) {
    lines.push(ln ? `${indent}${pyStringEscape(ln)}` : '')
  }
  lines.push(`${indent}"""`)
}

function appendIndentedDocLines(out: string[], text: string): void {
  for (const ln of text.split('\n')) {
    const trimmed = ln.replace(/^\s+/, '').trimEnd()
    out.push(trimmed ? `    ${trimmed}` : '')
  }
}

function pyStringEscape(s: string): string {
  return s.replaceAll('\\', '\\\\').replaceAll('"', '\\"')
}

/**
 * Split a JSDoc description body into a NumPy-style summary line and
 * the remaining extended body. Cuts at the earlier of (a) the first
 * sentence-ending `.` followed by whitespace, or (b) a blank line.
 * Internal newlines within the summary are collapsed to spaces.
 *
 * We restrict the sentence-end match to `.` (not `!` or `?`) because
 * the TS optional-marker `?` inside code spans (e.g. `{ R, G, B, A?, I? }`)
 * would otherwise split mid-clause. Authors who want a different split
 * boundary can add a blank line after the intended summary.
 *
 * Decimal points like `1.5` are safe because the next char is a digit,
 * not whitespace. Common abbreviations (`e.g.`) inside parens followed
 * by `,` (the niivue convention) likewise don't match `\.\s`.
 */
function splitSummaryAndBody(text: string): {
  summary: string
  extended: string
} {
  const trimmed = text.trim()
  if (!trimmed) return { summary: '', extended: '' }
  const blankIdx = trimmed.search(/\n\s*\n/)
  const sentenceMatch = /\.(?=\s|$)/.exec(trimmed)
  const sentenceEnd = sentenceMatch
    ? sentenceMatch.index + sentenceMatch[0].length
    : -1
  let cut: number
  if (blankIdx < 0 && sentenceEnd < 0) cut = trimmed.length
  else if (blankIdx < 0) cut = sentenceEnd
  else if (sentenceEnd < 0) cut = blankIdx
  else cut = Math.min(blankIdx, sentenceEnd)
  const summary = trimmed
    .slice(0, cut)
    .replace(/\s*\n\s*/g, ' ')
    .trim()
  const extended = trimmed.slice(cut).trim()
  return { summary, extended }
}

/**
 * Decide whether a method's return type carries a value Python should
 * await for, vs. being fire-and-forget. Promise<this> covers method-
 * chaining returns like `loadVolumes(...): Promise<this>`; the JS
 * instance is not serializable, so we treat it as void. So are the live
 * objects `addVolume`, `addMesh`, `addMeshLayer` and `addSignal` resolve with.
 */
function methodReturnsValue(returns: string): boolean {
  const trimmed = returns.trim()
  if (trimmed === 'void') return false
  if (trimmed === 'Promise<void>') return false
  if (trimmed === 'this') return false
  if (trimmed === 'Promise<this>') return false
  if (/^Promise<NV(Image|Mesh|MeshLayer|Signal) \| null>$/.test(trimmed))
    return false
  return true
}

// ============================================================
// JS shim emitter
// ============================================================

/**
 * Emit `static/widget.js`, the anywidget ESM module that:
 *   1. Reads non-null traitlets as NiiVue constructor overrides
 *   2. Constructs NiiVue and attaches it to a freshly-created canvas
 *   3. Seeds Python with NiiVue's *actual* current values (single source
 *      of truth: NiiVue's own defaults)
 *   4. Wires bidirectional reactive sync for read-write properties
 *   5. Forwards NiiVue events to Python via `model.send`
 *   6. Dispatches Python command messages to NiiVue methods
 *   7. Cleans up listeners and calls `nv.destroy()` on widget unmount
 */
function emitJs(api: ApiDescriptor): string {
  const propsRw = api.properties
    .filter((p) => p.hasSetter)
    .map((p) => [p.jsName, p.pyName] as const)
  const propsRo = api.readonlyProperties.map(
    (p) => [p.jsName, p.pyName] as const,
  )
  const events = api.events.map((e) => e.jsName)

  const lines: string[] = []
  lines.push('// This file is auto-generated by scripts/codegen.ts.')
  lines.push('// Do not edit by hand; re-run `bunx nx codegen ipyniivue`.')
  lines.push(`// Source: ${api.source}`)
  lines.push('')
  lines.push('// niivue is resolved at bundle time by Bun.build (called from')
  lines.push(
    '// scripts/codegen.ts). The output `widget.js` is self-contained;',
  )
  lines.push('// this template file is the small, reviewable input.')
  lines.push(
    '// nx-ignore-next-line: bundled widget asset, not a Python runtime dependency',
  )
  lines.push(`import NiiVue from '@niivue/niivue'`)
  lines.push(
    `import { conform, connectedLabel, otsu, removeHaze } from '@niivue/nv-ext-image-processing'`,
  )
  lines.push(
    `import { findDrawingBoundarySlices, interpolateMaskSlices } from '@niivue/nv-ext-drawing'`,
  )
  lines.push('')
  lines.push('// Image-processing transforms bundled from @niivue/nv-ext-*.')
  lines.push(
    '// Registered with NiiVue in initialize() so Python can apply them',
  )
  lines.push('// via __ext_apply_image_transform without shipping JS.')
  lines.push('const IMAGE_PROCESSING_TRANSFORMS = [')
  lines.push('  conform,')
  lines.push('  connectedLabel,')
  lines.push('  otsu,')
  lines.push('  removeHaze,')
  lines.push(']')
  lines.push('')
  lines.push('// [jsName, pyName] for read-write reactive properties.')
  lines.push('const PROPS_RW = [')
  for (const [js, py] of propsRw) {
    lines.push(`  [${jsString(js)}, ${jsString(py)}],`)
  }
  lines.push(']')
  lines.push('')
  lines.push(
    '// [jsName, pyName] for read-only properties (JS-to-Python only).',
  )
  lines.push('const PROPS_RO = [')
  for (const [js, py] of propsRo) {
    lines.push(`  [${jsString(js)}, ${jsString(py)}],`)
  }
  lines.push(']')
  lines.push('')
  lines.push('// Constructor-only options that NiiVue exposes as getters,')
  lines.push('// not setters. Python can still pass them before attach.')
  lines.push(
    '// Options whose setter throws on a bad value, such as a colormap',
  )
  lines.push('// a queued add_colormap registers, are set after the commands')
  lines.push('// queued before them, and a failure only warns.')
  lines.push('const STRICT_PROPS = new Set(["drawColormap"])')
  lines.push(
    `const SETTINGS = PROPS_RW.filter(([jsName]) => !STRICT_PROPS.has(jsName))
const applySettings = (nv, settings) => {
  for (const [jsName, v] of settings) {
    // forceDevicePixelRatio is a deprecated alias whose trait goes stale
    // when Python sets device_pixel_ratio; applied last, it would win.
    if (v === null || v === undefined || jsName === "forceDevicePixelRatio") continue
    try {
      if (JSON.stringify(nv[jsName]) !== JSON.stringify(v)) nv[jsName] = v
    } catch (err) {
      console.warn("ipyniivue: failed to set " + jsName + ":", err)
    }
  }
}`,
  )
  lines.push('const CONSTRUCTOR_PROPS = [')
  lines.push('  ...SETTINGS,')
  lines.push('  ["backend", "backend"],')
  lines.push(']')
  lines.push('')
  lines.push('// NiiVue events that we forward to Python via model.send.')
  lines.push('// `canvasResize` and `viewAttached` fire at every layout tick')
  lines.push('// during mount (tens to hundreds of times per second on cold')
  lines.push('// load), and forwarding each one to Python via model.send')
  lines.push('// floods the WebSocket. We have observed this disconnecting')
  lines.push('// the JupyterLab comm channel and crashing the widget. Skip')
  lines.push('// them; users rarely observe these and they have no Python-')
  lines.push('// side use cases that justify the bandwidth.')
  lines.push('const SKIP_EVENT_FORWARDING = new Set([')
  for (const e of SKIP_EVENT_FORWARDING) {
    lines.push(`  "${e}",`)
  }
  lines.push('])')
  lines.push(
    '// Commands whose promise lives until a later command ends it (an',
  )
  lines.push(
    '// animation runs until stopAnimation or a superseding animateTo).',
  )
  lines.push(
    '// They reply when they settle but do not hold the command queue.',
  )
  lines.push('const RELEASE_QUEUE_EARLY = new Set(["animateTo"])')
  lines.push(
    `// A failure of these is a loadError event in Python.
const LOAD_COMMANDS = new Set(${JSON.stringify(LOAD_COMMANDS)})`,
  )
  lines.push('const EVENTS = [')
  for (const e of events) {
    lines.push(`  ${jsString(e)},`)
  }
  lines.push(']')
  lines.push('')
  lines.push(
    '// Per-viewer runtime state. anywidget passes different proxy objects to',
  )
  lines.push(
    '// initialize() and render(), so key by the id Python gives each viewer',
  )
  lines.push(
    '// (_anywidget_id names the class: viewers sharing one module would collide).',
  )
  lines.push(
    '// Page-wide, because Jupyter imports this module once per viewer and',
  )
  lines.push('// broadcast_to has to find the others.')
  lines.push('const STATE = (globalThis.__ipyniivue_viewers ??= new Map())')
  lines.push('const createState = () => {')
  lines.push('  let initializedResolve = null')
  lines.push(
    '  const initializedPromise = new Promise((r) => { initializedResolve = r })',
  )
  lines.push('  let mountedResolve = null')
  lines.push(
    '  const mountedPromise = new Promise((r) => { mountedResolve = r })',
  )
  lines.push('  return {')
  lines.push('    nv: null,')
  lines.push('    extContext: null,')
  lines.push('    initializedResolve,')
  lines.push('    initializedPromise,')
  lines.push('    mountedResolve,')
  lines.push('    mountedPromise,')
  lines.push('    commandQueue: Promise.resolve(),')
  lines.push('    waiting: [], // not started, in order')
  lines.push(
    '    held: null, // commands kept back until the scene is replayed',
  )
  lines.push('    lastInboxSeq: 0,')
  lines.push('    attached: null,')
  lines.push('    hasAttached: false,')
  lines.push('    box: null,')
  lines.push('    views: [],')
  lines.push('    released: false,')
  lines.push('    links: null,')
  lines.push('  }')
  lines.push('}')
  lines.push('const getState = (model) => {')
  lines.push('  const key = model.get("_viewer_id")')
  lines.push('  let state = STATE.get(key)')
  lines.push('  if (!state) {')
  lines.push('    state = createState()')
  lines.push('    STATE.set(key, state)')
  lines.push('  }')
  lines.push('  return state')
  lines.push('}')
  lines.push("// Apply a viewer's broadcast_to to the targets now on the page.")
  lines.push('const applyLinks = ({ nv, links }) => {')
  lines.push(
    '  const targets = links.ids.map((id) => STATE.get(id)).filter((t) => t?.hasAttached)',
  )
  lines.push('  nv.broadcastTo(targets.map((t) => t.nv), links.opts)')
  lines.push('}')
  lines.push('// A viewer came or went: update those linked to it.')
  lines.push('const refreshLinksTo = (id) => {')
  lines.push('  for (const s of STATE.values()) {')
  lines.push('    if (s.nv && s.links?.ids.includes(id)) applyLinks(s)')
  lines.push('  }')
  lines.push('}')
  lines.push('')
  lines.push(
    '// Recursively coerce typed arrays (vec3/vec4 etc.) into plain arrays',
  )
  lines.push(
    '// before crossing the comm. Caps protect against NiiVue events like',
  )
  lines.push(
    '// volumeLoaded that carry the full voxel buffer in their detail;',
  )
  lines.push(
    '// serializing 50 MB across the WebSocket disconnects the kernel.',
  )
  lines.push('const TJS_TYPED_MAX = 1024')
  lines.push('const TJS_ARRAY_MAX = 4096')
  lines.push(
    "// `full` (trait sync, not events) keeps long arrays: an app's customData",
  )
  lines.push(
    "// is the user's own value, not a payload to trim. `response` (command",
  )
  lines.push('// results) ships large binary as base64 instead of dropping it.')
  lines.push(
    'const toJsonSafe = (v, seen, full = false, response = false) => {',
  )
  lines.push('  if (v == null) return v')
  lines.push('  const t = typeof v')
  lines.push(
    '  if (t === "function" || t === "symbol" || t === "undefined") return null',
  )
  lines.push(
    '  if (t === "bigint") return Number.isSafeInteger(Number(v)) ? Number(v) : String(v)',
  )
  lines.push('  if (ArrayBuffer.isView(v)) {')
  lines.push(
    '    if (response && v instanceof Uint8Array) return toBinaryPayload(v)',
  )
  lines.push('    if (full || v.length <= TJS_TYPED_MAX) return Array.from(v)')
  lines.push('    return response ? toBinaryPayload(v) : null')
  lines.push('  }')
  lines.push(
    '  if (response && v instanceof ArrayBuffer) return toBinaryPayload(v)',
  )
  lines.push(
    '  // As JSON writes them. Otherwise the echo from Python looks like a change.',
  )
  lines.push('  if (t === "number" && !Number.isFinite(v)) return null')
  lines.push('  if (t !== "object") return v')
  lines.push(
    '  // DOM events keep their fields in prototype getters, which Object.keys skips.',
  )
  lines.push(
    '  if (!response && typeof Event === "function" && v instanceof Event) {',
  )
  lines.push(
    '    const { type, button, buttons, shiftKey, ctrlKey, altKey, metaKey, clientX, clientY, pointerType } = v',
  )
  lines.push(
    '    return { type, button, buttons, shiftKey, ctrlKey, altKey, metaKey, clientX, clientY, pointerType }',
  )
  lines.push('  }')
  lines.push('  seen ??= new WeakSet()')
  lines.push('  if (seen.has(v)) return null')
  lines.push('  seen.add(v)')
  lines.push('  if (Array.isArray(v)) {')
  lines.push('    if (!full && v.length > TJS_ARRAY_MAX) return null')
  lines.push('    return v.map((x) => toJsonSafe(x, seen, full, response))')
  lines.push('  }')
  lines.push('  const out = {}')
  lines.push(
    '  for (const k of Object.keys(v)) out[k] = toJsonSafe(v[k], seen, full, response)',
  )
  lines.push('  return out')
  lines.push('}')
  lines.push('')
  lines.push('const PY_UNDEFINED_KEY = "__ipyniivue_undefined__"')
  lines.push('const SLOT_KEY = "__ipyniivue_slot__"')
  lines.push('const RESPONSE_BINARY_KEY = "__ipyniivue_binary__"')
  lines.push('const isPyUndefined = (v) => (')
  lines.push('  v && typeof v === "object" && v[PY_UNDEFINED_KEY] === true')
  lines.push(')')
  lines.push('const coerceCommandArgs = (args) => (')
  lines.push('  Array.isArray(args)')
  lines.push('    ? args.map((v) => (isPyUndefined(v) ? undefined : v))')
  lines.push('    : []')
  lines.push(')')
  lines.push(`const loadName = ({ cmd, args }) =>
  [args?.[cmd === "addMeshLayer" ? 1 : 0]].flat()
    .map((a) => String(a?.name ?? a?.url?.name ?? a?.url ?? a).slice(0, 200)).join(", ")`)
  lines.push('const bytesToBase64 = (bytes) => {')
  lines.push('  let binary = ""')
  lines.push('  const chunk = 0x8000')
  lines.push('  for (let i = 0; i < bytes.length; i += chunk) {')
  lines.push(
    '    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))',
  )
  lines.push('  }')
  lines.push('  return btoa(binary)')
  lines.push('}')
  lines.push('const toBinaryPayload = (v) => {')
  lines.push('  const bytes = ArrayBuffer.isView(v)')
  lines.push('    ? new Uint8Array(v.buffer, v.byteOffset, v.byteLength)')
  lines.push('    : new Uint8Array(v)')
  lines.push('  return {')
  lines.push('    [RESPONSE_BINARY_KEY]: true,')
  lines.push('    data: bytesToBase64(bytes),')
  lines.push('    byteLength: bytes.byteLength,')
  lines.push(
    '    dtype: v.constructor && v.constructor.name ? v.constructor.name : "ArrayBuffer",',
  )
  lines.push('  }')
  lines.push('}')
  lines.push('')
  lines.push(
    '// `initialize` runs once per Python widget instance. This is the',
  )
  lines.push(
    '// anywidget-recommended place for model-level wiring (msg:custom,',
  )
  lines.push('// change observers, NiiVue event listeners). Putting these in')
  lines.push('// `render` instead causes per-view re-registration and breaks')
  lines.push(
    "// JS-to-Python message routing. That's the bug that took us hours",
  )
  lines.push('// to find. See https://anywidget.dev/blog/anywidget-lifecycle/.')
  lines.push('async function initialize({ model }) {')
  lines.push('  const viewerId = model.get("_viewer_id")')
  lines.push(
    '  // The frontend rebuilt this model without destroying the old one.',
  )
  lines.push('  if (STATE.get(viewerId)?.nv) STATE.delete(viewerId)')
  lines.push('  const state = getState(model)')
  lines.push('')
  lines.push(`  // Outbox: messages wait here until Python acknowledges them. \`latest\`
  // (pointer-rate events) replaces a waiting event of the same name, unless
  // another message, such as a click, came between.
  // Python ignores a seq it has seen, so count on from its ack, which another
  // page showing this widget may have raised.
  let outbox = []
  let outboxSeq = 0
  const pendingTraits = new Map()
  const jsonBytes = (value) => new TextEncoder().encode(JSON.stringify(value)).length
  const fits = (bytes, items, trait) => {
    const ack = model.get("_msg_outbox_ack") || 0
    for (const m of items) if (m.seq > ack) bytes += m.bytes
    for (const [k, t] of pendingTraits) if (k !== trait && t.seq > ack) bytes += t.bytes
    return bytes <= 10e6
  }
  // Returns whether the body was sent. Jupyter closes the kernel
  // connection on a message over 10 MiB, and every waiting item and pending
  // mirrored trait can travel in one message. Errors and sync markers always go.
  const sendToPython = (body, latest = false) => {
    try {
      for (const key of ["error", "message"]) if (body[key]) body[key] = body[key].slice(0, 2000)
      const ack = model.get("_msg_outbox_ack") || 0
      const last = outbox.findLastIndex((m) => !m.latest)
      const waiting = outbox.filter((m, i) => m.seq > ack && !(latest && i > last && m.body.name === body.name))
      const bytes = jsonBytes(body)
      if (body.kind !== "error" && body.kind !== "sync" && body.ok !== false && !fits(bytes, waiting)) return false
      outbox = waiting
      outboxSeq = Math.max(outboxSeq, ack) + 1
      outbox.push({ seq: outboxSeq, latest, body, bytes })
      model.set("_msg_outbox", [...outbox])
      model.save_changes()
      return true
    } catch (err) {
      console.warn("ipyniivue: outbox write failed:", err)
      return false
    }
  }
  // Do not leave Python waiting on a closed viewer that may never be shown
  // again. The delay is for a cell that sends a command, then shows it.
  state.failIfClosed = (req) => req.reqId !== null && setTimeout(() => {
    if (!(state.released || state.attachFailed) || !req.msg || !state.waiting.includes(req)) return
    req.msg = null
    const error = "the viewer is closed or could not start; display it again first"
    sendToPython({ kind: "response", req_id: req.reqId, ok: false, error })
  }, 5000)
  // Colab drops what a Python background task sends once its cell has ended,
  // but not what Python sends while handling a message: so ask for it.
  const colabPoll = globalThis.google?.colab && setInterval(() => {
    model.send({ inbox_seen: (model.get("_msg_inbox") || []).at(-1)?.seq ?? state.lastInboxSeq })
  }, 1000)
`)
  lines.push('  const sameJsonValue = (a, b) => {')
  lines.push('    try { return JSON.stringify(a) === JSON.stringify(b) }')
  lines.push('    catch { return a === b }')
  lines.push('  }')
  lines.push('  const syncReadOnlyProperties = () => {')
  lines.push('    const nv = state.nv')
  lines.push('    if (!nv) return')
  lines.push('    let changed = false')
  lines.push(`    // NiiVue moves the crosshair without a change event.
    const fromViewer = state.fromViewer
    state.fromViewer = true
    for (const [jsName, pyName] of [...PROPS_RO, ["crosshairPos", "crosshair_pos"]]) {`)
  lines.push('      try {')
  lines.push('        const v = nv[jsName]')
  lines.push('        const safe = toJsonSafe(v) ?? null')
  lines.push('        if (!sameJsonValue(model.get(pyName), safe)) {')
  lines.push('          model.set(pyName, safe)')
  lines.push('          changed = true')
  lines.push('        }')
  lines.push('      } catch (err) {')
  lines.push(
    '        console.warn("ipyniivue: failed to sync " + pyName + ":", err)',
  )
  lines.push('      }')
  lines.push('    }')
  lines.push('    state.fromViewer = fromViewer')
  lines.push('    if (changed) {')
  lines.push('      try { model.save_changes() } catch (err) {')
  lines.push(
    '        console.warn("ipyniivue: read-only sync save failed:", err)',
  )
  lines.push('      }')
  lines.push('    }')
  lines.push('  }')
  lines.push('')
  lines.push('  // Command handler: Python-to-JS commands. Awaits mount before')
  lines.push(
    '  // touching `state.nv`; `__ready__` is the synthetic command behind',
  )
  lines.push('  // `nv.wait_ready()`.')
  lines.push(`  const runCommand = async (req) => {
    await state.mountedPromise
    // No msg: failIfClosed answered it, or a newer load replaced it.
    if (state.waiting.shift() === req && typeof req.msg?.cmd === "string") await execute(req.msg, req.reqId)
  }
  const execute = async (msg, reqId) => {`)
  lines.push('    const respond = (ok, payload) => {')
  lines.push('      if (reqId === null) return')
  lines.push('      const body = { kind: "response", req_id: reqId, ok }')
  lines.push('      if (ok) body.result = payload')
  lines.push('      else body.error = String(payload)')
  lines.push('      if (!sendToPython(body) && ok) {')
  lines.push(
    '        respond(false, "result is too large to send to Python (10 MB limit, about 7 MB of bytes, shared by waiting results)")',
  )
  lines.push('      }')
  lines.push('    }')
  lines.push(`    // Python keeps what a command replaced until it knows that it worked.
    const settle = (ok, kept) => { if (msg._id) sendToPython({ kind: "sync", id: msg._id, ok, kept }) }
    // A failed loadMeshes has removed the old meshes, and keeps the new ones
    // that fit the GPU: meshLoaded names them in the order of the load.
    let newMeshes = null
    const onMesh = (e) => newMeshes.push(e.detail.mesh)
    const fail = (err) => {
      settle(false, newMeshes?.flatMap((m, i) => state.nv.meshes.includes(m) ? [i] : []))
      if (LOAD_COMMANDS.has(msg.cmd)) {
        sendToPython({ kind: "error", source: msg.cmd, name: loadName(msg), message: String(err), awaited: reqId !== null })
      }
      if (reqId !== null) respond(false, err)
      else console.error("ipyniivue: command " + msg.cmd + " threw:", err)
    }
    if (msg._unread) return fail(msg._unread)
    // The scene so far, for a page that starts without it.
    if (msg.cmd === "__replay__") {
      for (const m of msg.args) {
        // Someone may await it: see receive().
        const req = state.waiting.find((r) => r.msg?._kept && r.msg._kept === m._kept)
        if (req) req.msg = null
        await execute(m, req?.reqId ?? null)
      }
      if (msg.args.some((m) => m.cmd === "loadDocument" || m.cmd === "resetSettings")) applySettings(state.nv, msg._settings)
      return
    }`)
  lines.push('    if (msg.cmd === "__ready__") {')
  lines.push('      if (reqId !== null) respond(true, msg._kept ? null : true)')
  lines.push('      return')
  lines.push('    }')
  lines.push('    // Composite extension command: apply a bundled transform to')
  lines.push(
    '    // the volume at args[1], optionally replacing the background.',
  )
  lines.push('    // Returns { name, elapsed_ms } so Python can show progress.')
  lines.push('    if (msg.cmd === "__ext_apply_image_transform") {')
  lines.push('      const args = coerceCommandArgs(msg.args)')
  lines.push('      const name = args[0]')
  lines.push('      const volIdx = args[1] ?? 0')
  lines.push('      const options = args[2] || {}')
  lines.push('      const replaceBg = !!args[3]')
  lines.push('      try {')
  lines.push(
    '        const ctx = state.extContext ?? (state.extContext = state.nv.createExtensionContext())',
  )
  lines.push('        const vol = ctx.volumes[volIdx]')
  lines.push('        if (!vol) {')
  lines.push(
    '          if (reqId !== null) respond(false, "no volume at index " + volIdx)',
  )
  lines.push('          return')
  lines.push('        }')
  lines.push('        const t0 = performance.now()')
  lines.push(
    '        const result = await ctx.applyVolumeTransform(name, vol, options)',
  )
  lines.push('        const info = state.nv.getVolumeTransformInfo(name)')
  lines.push('        if (info && info.resultDefaults) {')
  lines.push(
    '          if (info.resultDefaults.colormap) result.colormap = info.resultDefaults.colormap',
  )
  lines.push(
    '          if (info.resultDefaults.opacity != null) result.opacity = info.resultDefaults.opacity',
  )
  lines.push('        }')
  lines.push('        if (replaceBg) await ctx.removeAllVolumes()')
  lines.push('        await ctx.addVolume(result)')
  lines.push('        const elapsedMs = performance.now() - t0')
  lines.push(
    '        if (reqId !== null) respond(true, { name: name, elapsed_ms: elapsedMs })',
  )
  lines.push('      } catch (err) {')
  lines.push('        if (reqId !== null) respond(false, err)')
  lines.push(
    '        else console.error("ipyniivue: __ext_apply_image_transform threw:", err)',
  )
  lines.push('      }')
  lines.push('      return')
  lines.push('    }')
  lines.push(
    '    // Drawing extension: find first/last slices containing drawing data',
  )
  lines.push(
    '    // along an axis. Returns { first, last } or null. Reads the live',
  )
  lines.push(
    '    // bitmap from ctx.drawing; returns null if no drawing volume exists.',
  )
  lines.push('    if (msg.cmd === "__ext_drawing_find_boundaries") {')
  lines.push('      const args = coerceCommandArgs(msg.args)')
  lines.push('      const axis = args[0] ?? 0')
  lines.push('      try {')
  lines.push(
    '        const ctx = state.extContext ?? (state.extContext = state.nv.createExtensionContext())',
  )
  lines.push('        const dr = ctx.drawing')
  lines.push('        if (!dr) {')
  lines.push('          if (reqId !== null) respond(true, null)')
  lines.push('          return')
  lines.push('        }')
  lines.push('        const t0 = performance.now()')
  lines.push(
    '        const result = await findDrawingBoundarySlices(axis, dr.bitmap, dr.dims)',
  )
  lines.push('        const elapsedMs = performance.now() - t0')
  lines.push('        if (reqId !== null) {')
  lines.push(
    '          respond(true, result ? { first: result.first, last: result.last, elapsed_ms: elapsedMs } : null)',
  )
  lines.push('        }')
  lines.push('      } catch (err) {')
  lines.push('        if (reqId !== null) respond(false, err)')
  lines.push(
    '        else console.error("ipyniivue: __ext_drawing_find_boundaries threw:", err)',
  )
  lines.push('      }')
  lines.push('      return')
  lines.push('    }')
  lines.push(
    '    // Drawing extension: interpolate between drawn slices to fill gaps.',
  )
  lines.push(
    '    // Pulls the live bitmap, runs the worker, writes the result back via',
  )
  lines.push(
    '    // ctx.drawing.update. Returns { before, after, elapsed_ms } voxel counts.',
  )
  lines.push('    if (msg.cmd === "__ext_drawing_interpolate_slices") {')
  lines.push('      const args = coerceCommandArgs(msg.args)')
  lines.push('      const axis = args[0] ?? 0')
  lines.push('      const useIntensity = !!args[1]')
  lines.push('      const userOptions = args[2] || {}')
  lines.push('      try {')
  lines.push(
    '        const ctx = state.extContext ?? (state.extContext = state.nv.createExtensionContext())',
  )
  lines.push('        const dr = ctx.drawing')
  lines.push('        if (!dr) {')
  lines.push(
    '          if (reqId !== null) respond(false, "no drawing volume; call create_empty_drawing() first")',
  )
  lines.push('          return')
  lines.push('        }')
  lines.push('        const bg = ctx.backgroundVolume')
  lines.push('        const imageData = useIntensity && bg ? bg.imgRAS : null')
  lines.push(
    '        // imgRAS is raw; globalMin/globalMax are scaled by scl_slope and scl_inter.',
  )
  lines.push(
    '        const toRaw = (v) => (v - bg.hdr.scl_inter) / bg.hdr.scl_slope',
  )
  lines.push(
    '        const maxVal = useIntensity && bg ? (Math.max(Math.abs(toRaw(bg.globalMin)), Math.abs(toRaw(bg.globalMax))) || 1) : 1',
  )
  lines.push(
    '        const options = Object.assign({ sliceType: axis, useIntensityGuided: useIntensity }, userOptions)',
  )
  lines.push(
    '        const before = dr.bitmap.reduce((n, v) => n + (v > 0 ? 1 : 0), 0)',
  )
  lines.push('        const t0 = performance.now()')
  lines.push('        const newBitmap = await interpolateMaskSlices(')
  lines.push(
    '          dr.bitmap, dr.dims, imageData, maxVal, undefined, undefined, options,',
  )
  lines.push('        )')
  lines.push('        const elapsedMs = performance.now() - t0')
  lines.push(
    '        const after = newBitmap.reduce((n, v) => n + (v > 0 ? 1 : 0), 0)',
  )
  lines.push('        dr.update(newBitmap)')
  lines.push(
    '        if (reqId !== null) respond(true, { before: before, after: after, elapsed_ms: elapsedMs })',
  )
  lines.push('      } catch (err) {')
  lines.push('        if (reqId !== null) respond(false, err)')
  lines.push(
    '        else console.error("ipyniivue: __ext_drawing_interpolate_slices threw:", err)',
  )
  lines.push('      }')
  lines.push('      return')
  lines.push('    }')
  lines.push('    const nv = state.nv')
  lines.push('    if (!nv) {')
  lines.push('      respond(false, "NiiVue instance is not initialized")')
  lines.push('      return')
  lines.push('    }')
  lines.push('    if (msg.cmd === "broadcastTo") {')
  lines.push('      const [ids, opts] = coerceCommandArgs(msg.args)')
  lines.push('      state.links = { ids, opts }')
  lines.push('      applyLinks(state)')
  lines.push('      return')
  lines.push('    }')
  lines.push('    const fn = nv[msg.cmd]')
  lines.push('    if (typeof fn !== "function") {')
  lines.push('      const errMsg = "unknown command: " + msg.cmd')
  lines.push('      if (reqId !== null) respond(false, errMsg)')
  lines.push('      else console.warn("ipyniivue: " + errMsg)')
  lines.push('      return')
  lines.push('    }')
  lines.push('    const finish = (result) => {')
  lines.push('      syncReadOnlyProperties()')
  lines.push('      settle(true)')
  lines.push('      if (reqId !== null) {')
  lines.push(
    '        respond(true, toJsonSafe(result ?? null, undefined, false, true))',
  )
  lines.push('      }')
  lines.push('    }')
  lines.push('    const oldMesh = msg.cmd === "loadImage" && nv.meshes[0]')
  lines.push('    try {')
  lines.push('      const args = coerceCommandArgs(msg.args)')
  lines.push(`      if (msg.cmd === "loadMeshes") {
        newMeshes = []
        nv.addEventListener("meshLoaded", onMesh)
      }`)
  lines.push('      let result = fn.apply(nv, args)')
  lines.push('      if (result && typeof result.then === "function") {')
  lines.push('        if (RELEASE_QUEUE_EARLY.has(msg.cmd)) {')
  lines.push('          result.then(finish, fail)')
  lines.push('          return')
  lines.push('        }')
  lines.push('        result = await result')
  lines.push('      }')
  lines.push('      finish(result)')
  lines.push('    } catch (err) {')
  lines.push(
    '      // It was a mesh file, so the old meshes went as in loadMeshes.',
  )
  lines.push(
    '      if (oldMesh && !nv.meshes.includes(oldMesh)) newMeshes = []',
  )
  lines.push('      fail(err)')
  lines.push(`    } finally {
      if (newMeshes) nv.removeEventListener("meshLoaded", onMesh)
    }`)
  lines.push('  }')
  lines.push(`  // File bytes travel in traits of their own, named where the bytes belong.
  const readSlots = (v) => {
    if (Array.isArray(v)) return v.map(readSlots)
    if (!v || typeof v !== "object") return v
    if (!v[SLOT_KEY]) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, readSlots(x)]))
    const bytes = model.get(v[SLOT_KEY])
    if (!bytes) throw new Error("the file's bytes did not arrive")
    if (v.name) return new File([bytes], v.name)
    return new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))
  }
  // A load replaces what an earlier one shows, so drop one that has not started,
  // with the display commands meant for it. Anything else in between keeps both.
  const dropSuperseded = (part) => {
    const stale = []
    for (const req of state.waiting.toReversed()) {
      if (!req.msg) continue
      const { _part, _role } = req.msg
      if (req.reqId !== null || !_role) return
      if (_part !== part) continue
      stale.push(req)
      if (_role !== "load") continue
      if (req.msg._id) sendToPython({ kind: "sync", id: req.msg._id, ok: false, skipped: true })
      for (const r of stale) r.msg = null
      return
    }
  }
  const cmdHandler = (msg) => {
    if (msg?._role === "load") dropSuperseded(msg._part)`)
  lines.push('    const req = { msg, reqId: msg?.req_id ?? null }')
  lines.push(`    state.waiting.push(req)
    if (state.released || state.attachFailed) state.failIfClosed(req)`)
  lines.push('    state.commandQueue = state.commandQueue')
  lines.push('      .then(() => runCommand(req))')
  lines.push('      .catch((err) => {')
  lines.push("        console.error('ipyniivue: command queue error:', err)")
  lines.push('      })')
  lines.push('  }')
  lines.push(`  // Another page took the commands so far (this one was reloaded, or is a second
  // tab), so ask Python for the scene. What is still in the inbox waits for it;
  // the scene commands among that come with it.
  const page = Math.random().toString(36).slice(2)
  if (model.get("_msg_inbox_ack") > 0) {
    state.held = []
    const ask = () => sendToPython({ kind: "replay", page }, true)
    ask()
    // Again, as Python drops a message that another page numbered the same.
    state.asking = setInterval(ask, 3000)
  }
  const receive = (msg) => {
    if (msg?._page && (msg._page !== page || !state.held)) return
    // A document brings its own settings; those Python holds now are newer.
    if (msg?.cmd === "__replay__") {
      msg = { ...msg, _settings: SETTINGS.map(([jsName, pyName]) => [jsName, model.get(pyName)]) }
    }
    // Read now: Python empties the slots once the command is acknowledged.
    if (msg?._slots) {
      try { msg = { ...msg, args: readSlots(msg.args) } }
      catch (err) { msg = { ...msg, _unread: err } }
    }
    if (!state.held) return cmdHandler(msg)
    if (msg?.cmd !== "__replay__") return state.held.push(msg)
    clearInterval(state.asking)
    const held = state.held
    state.held = null
    cmdHandler(msg)
    for (const m of held) {
      if (!m._kept) cmdHandler(m)
      // The replay answers this, unless a later command undid it.
      else if (m.req_id) cmdHandler({ cmd: "__ready__", req_id: m.req_id, _kept: m._kept })
    }
  }`)
  lines.push('  const inboxHandler = () => {')
  lines.push('    const inbox = model.get("_msg_inbox")')
  lines.push('    if (!Array.isArray(inbox)) return')
  lines.push('    let highest = state.lastInboxSeq')
  lines.push('    for (const item of inbox) {')
  lines.push(
    '      const seq = item && typeof item.seq === "number" ? item.seq : null',
  )
  lines.push('      if (seq === null || seq <= state.lastInboxSeq) continue')
  lines.push('      state.lastInboxSeq = seq')
  lines.push('      receive(item.body)')
  lines.push('      if (seq > highest) highest = seq')
  lines.push('    }')
  lines.push(
    '    // Ack drained items so Python can prune binary payloads from',
  )
  lines.push(
    '    // _msg_inbox state. The ack reflects items received and queued',
  )
  lines.push(
    '    // for execution, not necessarily completed; that is fine because',
  )
  lines.push('    // the inbox is only there to bridge the cold-start race.')
  lines.push('    const prevAck = model.get("_msg_inbox_ack") || 0')
  lines.push('    if (highest > prevAck) {')
  lines.push('      model.set("_msg_inbox_ack", highest)')
  lines.push('      try { model.save_changes() } catch (err) {')
  lines.push('        console.warn("ipyniivue: inbox ack save failed:", err)')
  lines.push('      }')
  lines.push('    }')
  lines.push('  }')
  lines.push('  model.on("change:_msg_inbox", inboxHandler)')
  lines.push('  inboxHandler()')
  lines.push('')
  lines.push("  // Build NiiVue with constructor opts from user's overrides.")
  lines.push('  const opts = {}')
  lines.push('  for (const [jsName, pyName] of CONSTRUCTOR_PROPS) {')
  lines.push('    const v = model.get(pyName)')
  lines.push('    if (v !== null && v !== undefined) opts[jsName] = v')
  lines.push('  }')
  lines.push('  const thumbnailUrl = model.get("thumbnail_url")')
  lines.push('  if (thumbnailUrl !== null && thumbnailUrl !== undefined) {')
  lines.push('    opts.thumbnail = thumbnailUrl')
  lines.push('  }')
  lines.push('  state.nv = new NiiVue(opts)')
  lines.push('  // Register bundled image-processing transforms before any')
  lines.push('  // user command can land. Idempotent on re-register.')
  lines.push('  for (const transform of IMAGE_PROCESSING_TRANSFORMS) {')
  lines.push('    try { state.nv.registerVolumeTransform(transform) }')
  lines.push('    catch (err) {')
  lines.push(
    '      console.warn("ipyniivue: failed to register " + transform.name + ":", err)',
  )
  lines.push('    }')
  lines.push('  }')
  lines.push('  if (state.initializedResolve) {')
  lines.push('    state.initializedResolve()')
  lines.push('    state.initializedResolve = null')
  lines.push('  }')
  lines.push('')
  lines.push(
    '  // Property change observers: Python-to-JS. Each handler awaits',
  )
  lines.push('  // mount so changes set during cold start are applied as soon')
  lines.push('  // as `nv` is attached.')
  lines.push('  const observers = []')
  lines.push(
    "  // A strict prop's latest Python request not yet applied. Requests are",
  )
  lines.push(
    '  // queued in notification order: after commands already received (an',
  )
  lines.push(
    '  // add_colormap it may name), before later ones, which see it; a',
  )
  lines.push(
    '  // superseded one still reaches the viewer. While one is pending the',
  )
  lines.push(
    '  // mirror leaves the trait alone, so viewer changes cannot replace it',
  )
  lines.push(
    "  // (their change events, a superseded value's too, still reach Python).",
  )
  lines.push('  state.pending = {}')
  lines.push('  state.requestStrict = (jsName, v) => {')
  lines.push('    const request = { v }')
  lines.push('    state.pending[jsName] = request')
  lines.push('    state.commandQueue = state.commandQueue.then(async () => {')
  lines.push('      await state.mountedPromise')
  lines.push(
    '      if (state.pending[jsName] === request) delete state.pending[jsName]',
  )
  lines.push('      try {')
  lines.push('        if (state.nv[jsName] !== v) state.nv[jsName] = v')
  lines.push('      } catch (err) {')
  lines.push(
    '        console.warn("ipyniivue: failed to set " + jsName + ":", err)',
  )
  lines.push('      }')
  lines.push('    }).catch((err) => {')
  lines.push("      console.error('ipyniivue: command queue error:', err)")
  lines.push('    })')
  lines.push('  }')
  lines.push('  for (const [jsName, pyName] of PROPS_RW) {')
  lines.push('    const apply = (v) => {')
  lines.push('      try {')
  lines.push('        const nv = state.nv')
  lines.push('        if (nv && nv[jsName] !== v) {')
  lines.push('          nv[jsName] = v')
  lines.push(
    '          // A setter can change derived read-only properties (device_pixel_ratio',
  )
  lines.push('          // -> effective_device_pixel_ratio).')
  lines.push('          syncReadOnlyProperties()')
  lines.push('        }')
  lines.push('      } catch (err) {')
  lines.push(
    '        console.warn("ipyniivue: failed to set " + jsName + ":", err)',
  )
  lines.push('      }')
  lines.push('    }')
  lines.push('    const handler = async () => {')
  lines.push('      if (state.fromViewer) return')
  lines.push(
    '      if (STRICT_PROPS.has(jsName)) return state.requestStrict(jsName, model.get(pyName))',
  )
  lines.push('      await state.mountedPromise')
  lines.push('      apply(model.get(pyName))')
  lines.push('    }')
  lines.push('    model.on("change:" + pyName, handler)')
  lines.push('    observers.push([pyName, handler])')
  lines.push('  }')
  lines.push('')
  lines.push('  // NiiVue event listeners: JS-to-Python.')
  lines.push('  const RW_PY_NAME = new Map(PROPS_RW)')
  lines.push(
    '  const HIGH_FREQ_EVENTS = new Set(["locationChange", "azimuthElevationChange", "clipPlaneChange"])',
  )
  lines.push(
    '  const readSubscribed = () => { const v = model.get("_subscribed_events"); return Array.isArray(v) ? new Set(v) : null }',
  )
  lines.push('  let subscribedEvents = readSubscribed()')
  lines.push(
    '  const subHandler = () => { subscribedEvents = readSubscribed() }',
  )
  lines.push('  model.on("change:_subscribed_events", subHandler)')
  lines.push('  const evtListeners = []')
  lines.push('  for (const eventName of EVENTS) {')
  lines.push('    if (SKIP_EVENT_FORWARDING.has(eventName)) continue')
  lines.push('    const isHighFreq = HIGH_FREQ_EVENTS.has(eventName)')
  lines.push('    const handler = (e) => {')
  lines.push(
    '      // The event can change read-only state (annotation undo top); sync it',
  )
  lines.push(
    '      // first so a Python handler reads the new values. Pointer-rate events',
  )
  lines.push(
    '      // skip it; mid-drag state (isAnnotationInProgress) waits for the next event.',
  )
  lines.push('      if (!isHighFreq) syncReadOnlyProperties()')
  lines.push(
    '      // Mirror a viewer-side property change (document load, mouse) into',
  )
  lines.push(
    "      // its trait; sendToPython's save_changes flushes it. fromViewer keeps",
  )
  lines.push(
    '      // the observer from writing the JSON copy back into NiiVue.',
  )
  lines.push(
    '      const rw = eventName === "change" && RW_PY_NAME.get(e?.detail?.property)',
  )
  lines.push('      let mirrored = false')
  lines.push('      if (rw && !state.pending[e.detail.property]) {')
  lines.push(`        state.fromViewer = true
        try {
          const value = toJsonSafe(state.nv[e.detail.property], undefined, true) ?? null
          const bytes = jsonBytes(value)
          if (sameJsonValue(model.get(rw), value)) {
            // Python has it, and may have set it.
          } else if (fits(bytes, outbox, rw)) {
            model.set(rw, value)
            pendingTraits.set(rw, { seq: Math.max(outboxSeq, model.get("_msg_outbox_ack") || 0) + 1, bytes })
            mirrored = true
          } else {
            console.warn("ipyniivue: " + rw + " is too large to send to Python with what is waiting")
          }
        } catch {}
        state.fromViewer = false`)
  lines.push('      }')
  lines.push(`      let sent = false
      if (subscribedEvents === null || subscribedEvents.has(eventName)) {
        let detail = null
        try { detail = toJsonSafe(e && e.detail) } catch {}
        sent = sendToPython({ kind: "event", name: eventName, detail }, isHighFreq)
        if (!sent) console.warn("ipyniivue: " + eventName + " event is too large to send to Python")
      }
      if (mirrored && !sent) sendToPython({ kind: "sync" }, true)`)
  lines.push('    }')
  lines.push('    state.nv.addEventListener(eventName, handler)')
  lines.push('    evtListeners.push([eventName, handler])')
  lines.push('  }')
  lines.push('')
  lines.push('  const heightHandler = () => {')
  lines.push(
    '    if (state.box) state.box.style.height = model.get("height") + "px"',
  )
  lines.push('  }')
  lines.push('  model.on("change:height", heightHandler)')
  lines.push(`  // While the viewer has focus it keeps JupyterLab's shortcuts, many of them
  // single letters, from seeing the keys. JupyterLab listens before we can.
  state.listenForKeys = () => {
    if (!state.box) return
    for (const [name, value] of [["tabindex", "0"], ["data-lm-suppress-shortcuts", "true"]]) {
      if (model.get("key_events")?.length) state.box.setAttribute(name, value)
      else state.box.removeAttribute(name)
    }
  }
  model.on("change:key_events", state.listenForKeys)
  state.keyHandler = (e) => {
    if (!model.get("key_events")?.includes(e.key)) return
    e.preventDefault()
    e.stopPropagation()
    if (!subscribedEvents?.has("keyDown")) return
    const { key, shiftKey, ctrlKey, altKey, metaKey } = e
    sendToPython({ kind: "event", name: "keyDown", detail: { key, shiftKey, ctrlKey, altKey, metaKey } })
  }`)
  lines.push('')
  lines.push('  // Cleanup on widget disposal.')
  lines.push('  return () => {')
  lines.push('    clearInterval(colabPoll)')
  lines.push('    clearInterval(state.asking)')
  lines.push('    state.waiting = []')
  lines.push('    model.off("change:_msg_inbox", inboxHandler)')
  lines.push('    model.off("change:_subscribed_events", subHandler)')
  lines.push('    model.off("change:height", heightHandler)')
  lines.push('    model.off("change:key_events", state.listenForKeys)')
  lines.push('    for (const [pyName, handler] of observers) {')
  lines.push('      model.off("change:" + pyName, handler)')
  lines.push('    }')
  lines.push('    const nv = state.nv')
  lines.push(
    '    if (state.extContext && typeof state.extContext.dispose === "function") {',
  )
  lines.push('      try { state.extContext.dispose() } catch {}')
  lines.push('    }')
  lines.push('    state.extContext = null')
  lines.push('    if (nv) {')
  lines.push('      for (const [eventName, handler] of evtListeners) {')
  lines.push('        nv.removeEventListener(eventName, handler)')
  lines.push('      }')
  lines.push('      if (typeof nv.destroy === "function") nv.destroy()')
  lines.push('    }')
  lines.push('    state.nv = null')
  lines.push('    if (STATE.get(viewerId) === state) STATE.delete(viewerId)')
  lines.push('    refreshLinksTo(viewerId)')
  lines.push('  }')
  lines.push('}')
  lines.push('')
  lines.push(
    '// `render` runs per view (potentially multiple times for one model)',
  )
  lines.push(
    '// and only handles DOM work: create a canvas, attach `nv` to it,',
  )
  lines.push('// seed Python with NiiVue defaults on first attach.')
  lines.push('async function render({ model, el }) {')
  lines.push('  const state = getState(model)')
  lines.push('  await state.initializedPromise')
  lines.push('  const nv = state?.nv')
  lines.push('  if (!state || !nv) {')
  lines.push(
    "    console.error('ipyniivue: render called without an initialized NiiVue')",
  )
  lines.push('    return')
  lines.push('  }')
  lines.push(`  // NiiVue draws to one canvas: a second view takes it from the first and gives
  // it back when it closes. The box stays when NiiVue replaces the canvas.
  if (!state.box) {
    const box = document.createElement("div")
    box.style.height = model.get("height") + "px"
    const canvas = document.createElement("canvas")
    canvas.style.cssText = "width:100%;height:100%;display:block"
    box.appendChild(canvas)
    // NiiVue uses right-drag, so keep JupyterLab's cell menu closed.
    // Shift + right-click still opens it.
    box.addEventListener("contextmenu", (e) => {
      if (e.shiftKey) return
      e.preventDefault()
      e.stopPropagation()
    })
    box.addEventListener("keydown", state.keyHandler)
    state.box = box
    state.listenForKeys()
  }
  el.appendChild(state.box)
  state.views.push(el)
  const removeView = () => {
    state.views.splice(state.views.indexOf(el), 1)
    state.views.at(-1)?.appendChild(state.box)
  }`)
  lines.push('  // One animation frame for layout to measure the parent.')
  lines.push('  await new Promise((r) => requestAnimationFrame(() => r()))')
  lines.push('')
  lines.push(`  if (state.released) {
    // Not restoreContext(): NiiVue takes that for a GPU failure and stops
    // rebuilding after two.
    state.released = false
    state.rebuilt = nv.reinitializeView().then((ok) => {
      if (ok) state.mountedResolve?.()
      else {
        state.released = true
        state.waiting.forEach(state.failIfClosed)
      }
      return ok
    })
  }
  // A second view can arrive while the first is still rebuilding.
  if ((await state.rebuilt) === false) {
    removeView()
    el.textContent = "NiiVue could not redraw this viewer. Display it again to retry."
    return
  }`)
  lines.push(
    '  // Only the first render performs the attach + seed. Subsequent',
  )
  lines.push('  // views reuse it.')
  lines.push(`  state.attachFailed = false
  state.attached ??= nv.attachToCanvas(state.box.firstChild)
  try {
    await state.attached
  } catch (err) {
    state.attached = null
    state.attachFailed = true
    state.waiting.forEach(state.failIfClosed)
    removeView()
    throw err
  }`)
  lines.push('  if (!state.hasAttached) {')
  lines.push('    state.hasAttached = true')
  lines.push('    refreshLinksTo(model.get("_viewer_id"))')
  lines.push(
    '    // A value Python set before display wins: the constructor ignores',
  )
  lines.push('    // options it does not know (customData, slideTool, ...).')
  lines.push(`    applySettings(nv, SETTINGS.map(([jsName, pyName]) => [jsName, model.get(pyName)]))
    // A strict value set before display, unless a notification queued it.
    for (const [jsName, pyName] of PROPS_RW) {
      const v = model.get(pyName)
      if (v === null || v === undefined || !STRICT_PROPS.has(jsName)) continue
      if (!state.pending[jsName]) state.requestStrict(jsName, v)
    }`)
  lines.push(
    "    // Seed Python with NiiVue's actual current values (RW in full, as",
  )
  lines.push(
    '    // the change mirror does). fromViewer: a seeded default is not a',
  )
  lines.push(
    '    // Python request (it would replay over a queued document load).',
  )
  lines.push('    state.fromViewer = true')
  lines.push(
    '    for (const [props, full] of [[PROPS_RW, true], [PROPS_RO, false]]) {',
  )
  lines.push('      for (const [jsName, pyName] of props) {')
  lines.push('        if (state.pending[jsName]) continue')
  lines.push('        try {')
  lines.push('          const v = nv[jsName]')
  lines.push(
    '          if (v !== undefined) model.set(pyName, toJsonSafe(v, undefined, full))',
  )
  lines.push('        } catch (err) {')
  lines.push(
    '          console.warn("ipyniivue: failed to seed " + pyName + ":", err)',
  )
  lines.push('        }')
  lines.push('      }')
  lines.push('    }')
  lines.push('    state.fromViewer = false')
  lines.push('    if (state.mountedResolve) {')
  lines.push('      state.mountedResolve()')
  lines.push('      state.mountedResolve = null')
  lines.push('    }')
  lines.push('    try {')
  lines.push('      model.save_changes()')
  lines.push('    } catch (err) {')
  lines.push(
    "      console.warn('ipyniivue: failed to sync initial state:', err)",
  )
  lines.push('    }')
  lines.push('  }')
  lines.push('  return () => {')
  lines.push(`    removeView()
    // Rerunning a cell drops its view but Python keeps the old widget. Free
    // the GPU: browsers allow about 16 WebGL contexts, then blank the oldest.
    // NiiVue rebuilds the scene if the widget is shown again.
    setTimeout(() => {
      if (state.views.length || !state.nv || !state.hasAttached || state.released) return
      const gl = state.box.firstChild.getContext("webgl2")
      const ext = gl?.getExtension("WEBGL_lose_context")
      if (!ext) return
      ext.loseContext()
      state.released = true
      // Commands wait for the next view, as they did for the first.
      state.mountedPromise = new Promise((r) => { state.mountedResolve = r })
      state.waiting.forEach(state.failIfClosed)
    }, 1000)`)
  lines.push('  }')
  lines.push('}')
  lines.push('')
  lines.push('export default { initialize, render }')
  lines.push('')
  return lines.join('\n')
}

function jsString(s: string): string {
  return JSON.stringify(s)
}
