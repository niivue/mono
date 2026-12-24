import { expect, test } from 'bun:test'
import { indexDicomWsiOnThread } from './dicomIndex'
import { indexDicomWsi } from './indexDicomWsi'
import { dicomFiles } from './testing/dicom'

test('indexDicomWsi indexes on this thread, reports progress per file, stops on abort', async () => {
  const fs = await dicomFiles('bot.dcm', 'sparse.dcm', 'not-dicom.dcm')
  const seen: number[][] = []
  const index = await indexDicomWsi(fs, {
    onProgress: (d, t) => seen.push([d, t]),
  })
  expect(index.slides.length).toBe(2)
  expect(index).toEqual(await indexDicomWsiOnThread(fs))
  expect(seen).toEqual([
    [1, 3],
    [2, 3],
    [3, 3],
  ])
  const ac = new AbortController()
  const done: number[] = []
  const indexing = indexDicomWsi(fs, {
    signal: ac.signal,
    onProgress: (d) => {
      done.push(d)
      if (d === 1) ac.abort()
    },
  })
  await expect(indexing).rejects.toMatchObject({ name: 'AbortError' })
  expect(done).toEqual([1])
  await expect(indexDicomWsi(fs, { signal: ac.signal })).rejects.toMatchObject({
    name: 'AbortError',
  })
})
