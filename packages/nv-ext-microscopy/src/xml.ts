/** An element of the XML in a microscope file; tags lose their namespace. */
export interface XmlNode {
  tag: string
  attributes: Record<string, string>
  children: XmlNode[]
  text: string
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
}
export const unescapeXml = (text: string) =>
  text.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (whole, dec, hex, name) =>
    name
      ? (ENTITIES[name] ?? whole)
      : String.fromCodePoint(dec ? Number(dec) : Number.parseInt(hex, 16)),
  )

/** The attributes in the text of an opening tag, namespaces kept. */
export function attributesOf(tag: string): Record<string, string> {
  const attributes: Record<string, string> = {}
  // A key without a value matches too, so that it is scanned once.
  for (const [, key, double, single] of tag.matchAll(
    /([^\s=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g,
  )) {
    const value = double ?? single
    if (value !== undefined) attributes[key] = unescapeXml(value)
  }
  return attributes
}

/**
 * The document as a tree, under an unnamed root. Enough for the metadata these
 * files hold, and unlike `DOMParser` it also runs in a worker.
 */
export function parseXml(source: string): XmlNode {
  const root: XmlNode = { tag: '', attributes: {}, children: [], text: '' }
  const open = [root]
  // Unclosed parts match to the end, names take no quotes and match whole, else
  // a damaged file costs a scan to the end from every '<' or letter.
  const tokens =
    /<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[([\s\S]*?)(?:\]\]>|$)|<[?!][^>]*>?|<(\/?)([^\s/<>"'=]+)(?![^\s/<>"'=])((?:"[^"]*"|'[^']*'|[^"'<>])*?)(\/?)>|([^<]+)/g
  for (const [, raw, close, name, inside, leaf, text] of source.matchAll(
    tokens,
  )) {
    const parent = open[open.length - 1]
    if (raw || text) parent.text += raw ?? unescapeXml(text)
    if (!name) continue
    if (close) {
      if (open.length > 1) open.pop()
      continue
    }
    const node: XmlNode = {
      tag: name.slice(name.indexOf(':') + 1),
      attributes: attributesOf(inside),
      children: [],
      text: '',
    }
    parent.children.push(node)
    if (!leaf) open.push(node)
  }
  return root
}

/** The nodes reached by following `path` down from `node`. */
export const nodesAt = (
  node: XmlNode | undefined,
  ...path: string[]
): XmlNode[] =>
  path.reduce(
    (nodes, tag) =>
      nodes.flatMap((n) => n.children.filter((c) => c.tag === tag)),
    node ? [node] : [],
  )

/** Every node called `tag` below `node`, in document order. */
export const nodesNamed = (node: XmlNode | undefined, tag: string): XmlNode[] =>
  (node?.children ?? []).flatMap((child) => [
    ...(child.tag === tag ? [child] : []),
    ...nodesNamed(child, tag),
  ])

/** The text of the first node at `path`, trimmed. */
export const textAt = (node: XmlNode | undefined, ...path: string[]) =>
  nodesAt(node, ...path)[0]?.text.trim() ?? ''
