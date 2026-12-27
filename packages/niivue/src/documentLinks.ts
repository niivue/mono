/**
 * What a `loadDocument` URL refers to, passed to `resolveUrl` so a caller can
 * treat content (volumes, meshes) differently from decoration (the thumbnail).
 */
export type DocumentLinkKind = 'volume' | 'mesh' | 'thumbnail'

/**
 * `loadDocument`'s `resolveUrl`: returns the URL to fetch instead, a `File`
 * holding the content (its name's extension selects the reader), or `null` to
 * skip what it refers to. It may return a promise.
 */
export type DocumentUrlResolver = (
  url: string,
  kind: DocumentLinkKind,
) => string | File | null | Promise<string | File | null>

/**
 * The document entry to load, with its link resolved, or `null` to skip it. An
 * entry resolved to a `File` keeps its link, so saving again writes it.
 *
 * Only a linked entry (a `url` and no embedded `data`) reaches `resolve`; an
 * embedded entry keeps its `url` as a label and loads as is. Without a
 * resolver every entry loads unchanged.
 *
 * A pure function, so the rule is unit-tested apart from document
 * reconstruction (which fetches and decodes; see loadDocument.*.test.ts).
 */
export async function resolveLinkedEntry<
  T extends { url?: string; data?: unknown },
>(
  entry: T,
  kind: Exclude<DocumentLinkKind, 'thumbnail'>,
  resolve?: DocumentUrlResolver,
): Promise<{ entry: T; file?: File } | null> {
  if (!resolve || entry.data || !entry.url) return { entry }
  const url = await resolve(entry.url, kind)
  if (url === null) return null
  if (url instanceof File) return { entry, file: url }
  return { entry: url === entry.url ? entry : { ...entry, url } }
}
