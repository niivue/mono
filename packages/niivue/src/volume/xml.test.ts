import { expect, test } from 'bun:test'
import { parseXml } from './xml'

test('damaged XML is read in linear time', () => {
  const started = performance.now()
  for (const unit of ['"<"y', '<!', '<!--', '<![CDATA['])
    parseXml(`<x${unit.repeat(16000)}`)
  // About 4 s before unclosed parts and quoted names were matched in one pass.
  expect(performance.now() - started).toBeLessThan(500)
  const tree = parseXml(
    `<?xml?><a:R x="1" y='2'><b k="&lt;">t</b><![CDATA[<c>]]></a:R>`,
  )
  expect(tree.children[0]).toMatchObject({ tag: 'R', text: '<c>' })
})
