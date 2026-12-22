/**
 * Nikon's metadata tree ("CLX variant"), stored as XML in ND2 2.x and as a
 * binary form in 3.x. Both give the same named values; list items are unnamed.
 * Layout from Python `nd2` (BSD-3).
 */
export type ClxValue = number | string | boolean | Uint8Array | ClxTree
export type ClxTree = [name: string, value: ClxValue][]

export const isTree = (value: unknown): value is ClxTree => Array.isArray(value)

/** The first value called `name`. */
export const get = (tree: ClxTree | undefined, name: string) =>
  tree?.find(([key]) => key === name)?.[1]

export function getTree(tree: ClxTree | undefined, name: string) {
  const value = get(tree, name)
  return isTree(value) ? value : undefined
}

export function getNumber(tree: ClxTree | undefined, name: string) {
  const value = get(tree, name)
  return typeof value === 'number' ? value : 0
}

/** The branches of a list, whatever their names. */
export const branches = (tree: ClxTree | undefined): ClxTree[] =>
  (tree ?? []).map(([, value]) => value).filter(isTree)

const utf16 = new TextDecoder('utf-16le')

function parseBinary(bytes: Uint8Array): ClxTree {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let at = 0
  const u64 = () => {
    at += 8
    return Number(view.getBigUint64(at - 8, true))
  }
  const level = (count: number): ClxTree => {
    const tree: ClxTree = []
    for (let i = 0; i < count && at < bytes.length; i++) {
      const start = at
      const type = bytes[at]
      const nameEnd = at + 2 + bytes[at + 1] * 2
      const name = utf16.decode(bytes.subarray(at + 2, nameEnd - 2))
      at = nameEnd
      let value: ClxValue
      switch (type) {
        case 1:
          value = bytes[at++] !== 0
          break
        case 2:
          value = view.getInt32(at, true)
          at += 4
          break
        case 3:
          value = view.getUint32(at, true)
          at += 4
          break
        case 4:
          value = Number(view.getBigInt64(at, true))
          at += 8
          break
        case 5:
        case 7:
          value = u64()
          break
        case 6:
          value = view.getFloat64(at, true)
          at += 8
          break
        case 8: {
          const from = at
          while (view.getUint16(at, true) !== 0) at += 2
          value = utf16.decode(bytes.subarray(from, at))
          at += 2
          break
        }
        case 9: {
          const length = u64()
          value = bytes.subarray(at, at + length)
          at += length
          break
        }
        case 11: {
          const items = view.getUint32(at, true)
          at += 4
          const length = u64()
          value = level(items)
          if (start + length < at) throw new Error('ND2: damaged metadata')
          // An index of the items follows them.
          at = start + length + items * 8
          break
        }
        default:
          throw new Error(`ND2: unknown metadata type ${type}`)
      }
      tree.push([name, value])
    }
    return tree
  }
  return level(1)
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
}
const unescapeXml = (text: string) =>
  text.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (whole, dec, hex, name) =>
    name
      ? (ENTITIES[name] ?? whole)
      : String.fromCodePoint(dec ? Number(dec) : Number.parseInt(hex, 16)),
  )

/** Nikon's XML is tags and attributes only, so no DOM is needed. */
function parseXml(bytes: Uint8Array): ClxTree {
  const root: ClxTree = []
  const open = [root]
  const tags = /<(\/?)([\w:.-]+)((?:\s+[\w:.-]+="[^"]*")*)\s*(\/?)>/g
  for (const [, close, tag, attributes, leaf] of new TextDecoder()
    .decode(bytes)
    .matchAll(tags)) {
    if (close) {
      if (open.length > 1) open.pop()
      continue
    }
    const parent = open[open.length - 1]
    const name = tag === 'no_name' ? '' : tag
    const type = /\sruntype="([^"]*)"/.exec(attributes)?.[1] ?? ''
    const text = /\svalue="([^"]*)"/.exec(attributes)?.[1]
    if (text === undefined) {
      const tree: ClxTree = []
      parent.push([name, tree])
      if (!leaf) open.push(tree)
      continue
    }
    parent.push([
      name,
      type === 'bool'
        ? /^(true|1)$/i.test(text)
        : /^(lx_|double|float)/.test(type)
          ? Number(text)
          : unescapeXml(text),
    ])
    // A value written as an open tag still has its closing one.
    if (!leaf) open.push([])
  }
  return root
}

/** Parse a metadata chunk, without the wrapper that names its class. */
export function parseClx(bytes: Uint8Array): ClxTree {
  let tree = bytes[0] === 0x3c ? parseXml(bytes) : parseBinary(bytes)
  while (tree.length === 1 && isTree(tree[0][1])) tree = tree[0][1]
  return tree
}
