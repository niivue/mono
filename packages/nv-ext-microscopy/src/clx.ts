/**
 * Nikon's metadata tree ("CLX variant"), stored as XML in ND2 2.x and as a
 * binary form in 3.x. Both give the same named values; list items are unnamed.
 * Layout from Python `nd2` (BSD-3).
 */
import { parseXml, type XmlNode } from '@niivue/niivue'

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

/** Nikon's XML: a list is a node of nodes, a value an attribute. */
const treeOf = (node: XmlNode): ClxTree =>
  node.children.map((child) => {
    const name = child.tag === 'no_name' ? '' : child.tag
    const { runtype = '', value } = child.attributes
    if (value === undefined) return [name, treeOf(child)]
    if (runtype === 'bool') return [name, /^(true|1)$/i.test(value)]
    const isNumber = /^(lx_|double|float)/.test(runtype)
    return [name, isNumber ? Number(value) : value]
  })

/** Parse a metadata chunk, without the wrapper that names its class. */
export function parseClx(bytes: Uint8Array): ClxTree {
  let tree =
    bytes[0] === 0x3c
      ? treeOf(parseXml(new TextDecoder().decode(bytes)))
      : parseBinary(bytes)
  while (tree.length === 1 && isTree(tree[0][1])) tree = tree[0][1]
  return tree
}
