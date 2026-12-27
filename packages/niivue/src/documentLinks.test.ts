import { describe, expect, test } from 'bun:test'
import { type DocumentLinkKind, resolveLinkedEntry } from './documentLinks'

describe('resolveLinkedEntry', () => {
  test('without a resolver every entry loads unchanged', async () => {
    const entry = { url: 'a.nii.gz' }
    expect((await resolveLinkedEntry(entry, 'volume'))?.entry).toBe(entry)
  })

  test('a linked entry loads from the URL the resolver returns', async () => {
    const entry = { url: 'a.nii.gz', name: 'a' }
    const resolved = await resolveLinkedEntry(
      entry,
      'volume',
      (url) => `https://host/${url}`,
    )
    expect(resolved).toEqual({
      entry: { url: 'https://host/a.nii.gz', name: 'a' },
    })
    // The document's own entry is not rewritten.
    expect(entry.url).toBe('a.nii.gz')
  })

  test('a resolver returning null skips the entry', async () => {
    expect(
      await resolveLinkedEntry({ url: 'a.mz3' }, 'mesh', () => null),
    ).toBeNull()
  })

  test('the resolver is told what kind of link it sees', async () => {
    const kinds: DocumentLinkKind[] = []
    const resolve = (url: string, kind: DocumentLinkKind) => {
      kinds.push(kind)
      return url
    }
    await resolveLinkedEntry({ url: 'a.nii.gz' }, 'volume', resolve)
    await resolveLinkedEntry({ url: 'a.mz3' }, 'mesh', resolve)
    expect(kinds).toEqual(['volume', 'mesh'])
  })

  test('an embedded entry never reaches the resolver, even with a url', async () => {
    let calls = 0
    const entry = { url: 'a.nii.gz', data: new Uint8Array(4) }
    const resolved = await resolveLinkedEntry(entry, 'volume', () => {
      calls += 1
      return null
    })
    expect(resolved?.entry).toBe(entry)
    expect(calls).toBe(0)
  })

  test('an entry with neither url nor data is left to the loader', async () => {
    let calls = 0
    const entry: { name: string; url?: string } = { name: 'empty' }
    expect(
      await resolveLinkedEntry(entry, 'volume', () => {
        calls += 1
        return null
      }),
    ).toEqual({ entry })
    expect(calls).toBe(0)
  })
})
