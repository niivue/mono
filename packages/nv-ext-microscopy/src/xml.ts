import type { XmlNode } from '@niivue/niivue'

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
