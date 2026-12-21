import { expect, test } from 'bun:test'
import { UrlTileSource } from './urlTiles'

test('a cancelled read that lands late does not mark its replacement hit', async () => {
  const statuses: string[] = []
  const reads: ((bytes: Uint8Array) => void)[] = []
  class Source extends UrlTileSource {
    constructor() {
      super({} as never, async () => new Response())
    }
    protected tileUrl() {
      return 'tile'
    }
    protected readTile() {
      return new Promise<Uint8Array>((resolve) => reads.push(resolve))
    }
  }
  const source = new Source()
  source.bind({
    pushRangeEvent: () => {},
    updateRangeEvent: (_label: string, status: string) => statuses.push(status),
    addWireBytes: () => {},
  } as never)
  const cancel = new AbortController()
  const late = source.fetchTileBytes(
    {} as never,
    {} as never,
    'L0',
    cancel.signal,
  )
  cancel.abort()
  reads[0](new Uint8Array([1]))
  await expect(late).rejects.toThrow()
  expect(statuses).toEqual([])
})
