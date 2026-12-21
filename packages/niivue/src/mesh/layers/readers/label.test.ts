import { expect, test } from 'bun:test'
import { compositeLayers, loadLayersFromOptions } from '@/mesh/layers'
import type { NVMeshLayer } from '@/NVTypes'

const label = (name: string, rows: string[]) =>
  new File([`#!ascii label\n${rows.length}\n${rows.join('\n')}\n`], name)

test('FreeSurfer labels bind into one label layer, as mris_label2annot', async () => {
  const positions = new Float32Array(5 * 3)
  const [layer] = await loadLayersFromOptions(
    [
      {
        url: [
          label('lh.V1.label', ['1 0 0 0 0.9', '2 0 0 0 0.2', '3 0 0 0 0.6']),
          label('lh.V2.thresh.label', [
            '2 0 0 0 0.6',
            '3 0 0 0 0.6',
            '4 0 0 0 0',
          ]),
        ],
      },
    ],
    positions,
  )
  // Vertex 2: the higher value (V2) wins; vertex 3: a tie goes to the later.
  expect(Array.from(layer.values)).toEqual([0, 1, 2, 2, 2])
  expect(layer.colormapLabel?.labels).toEqual(['', 'V1', 'V2'])
  // Hiding a label shows the mesh beneath, not a hole.
  expect(layer.isHiddenLabelCulled).toBe(false)
  // One label with values is a statistical map that colours exactly its
  // vertices, a lone value and a negative map too; one without values is a
  // region.
  const [stat, signed, region] = await loadLayersFromOptions(
    [
      { url: label('lh.V1.label', ['1 0 0 0 0.9']) },
      { url: label('lh.t.label', ['1 0 0 0 -1', '3 0 0 0 -2']) },
      { url: label('lh.V1.label', ['1 0 0 0 0', '3 0 0 0 0']) },
    ],
    positions,
  )
  const drawn = (layer: NVMeshLayer) => {
    const colors = new Uint32Array(5)
    compositeLayers(null, [0, 0, 0, 1], [layer], colors)
    return Array.from(colors, (c) => c !== colors[0])
  }
  expect(stat.colormapLabel).toBeNull()
  expect(drawn(stat)).toEqual([false, true, false, false, false])
  expect(drawn(signed)).toEqual([false, true, false, true, false])
  expect(region.colormapLabel?.labels).toEqual(['', 'V1'])
  // A label made on another surface can name a vertex this mesh lacks.
  await expect(
    loadLayersFromOptions(
      [{ url: label('lh.x.label', ['7 0 0 0 0']) }],
      positions,
    ),
  ).rejects.toThrow('names vertex 7')
  // A file without a count (an HTML error page) is refused, not an empty region.
  await expect(
    loadLayersFromOptions(
      [{ url: new File(['#!ascii label\n'], 'x.label') }],
      positions,
    ),
  ).rejects.toThrow('not a vertex count')
  for (const row of ['1 0 0 0', '1 0 0 0 Infinity', '1junk 0 0 0 1']) {
    await expect(
      loadLayersFromOptions([{ url: label('lh.x.label', [row]) }], positions),
    ).rejects.toThrow('LABEL line 3')
  }
})
