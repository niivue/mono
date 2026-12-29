import { decodeXmlEntities, parseAttributes } from './tiffMetadata'

/** An element of an XML document; tags lose their namespace. */
export interface XmlNode {
  tag: string
  attributes: Record<string, string>
  children: XmlNode[]
  text: string
}

/**
 * The document as a tree, under an unnamed root. Enough for the metadata image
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
    if (raw || text) parent.text += raw ?? decodeXmlEntities(text)
    if (!name) continue
    if (close) {
      if (open.length > 1) open.pop()
      continue
    }
    const node: XmlNode = {
      tag: name.slice(name.indexOf(':') + 1),
      attributes: parseAttributes(inside),
      children: [],
      text: '',
    }
    parent.children.push(node)
    if (!leaf) open.push(node)
  }
  return root
}
