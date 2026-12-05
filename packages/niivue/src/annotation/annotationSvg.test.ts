import { describe, expect, test } from 'bun:test'
import { SLICE_TYPE } from '@/NVConstants'
import type { VectorAnnotation } from '@/NVTypes'
import { annotationsToSVG } from './annotationSvg'

const makeAnn = (over: Partial<VectorAnnotation> = {}): VectorAnnotation => ({
  id: 'a1',
  label: 1,
  group: 'g',
  sliceType: SLICE_TYPE.AXIAL,
  slicePosition: 0,
  polygons: [
    {
      outer: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
        { x: 0, y: 10 },
      ],
      holes: [],
    },
  ],
  style: {
    fillColor: [1, 0, 0, 0.3],
    strokeColor: [1, 0, 0, 1],
    strokeWidth: 2,
  },
  ...over,
})

describe('annotationsToSVG', () => {
  test('emits a path for a matching axial annotation with fill + stroke', () => {
    const svg = annotationsToSVG({
      annotations: [makeAnn()],
      sliceType: SLICE_TYPE.AXIAL,
    })
    expect(svg).toContain('<path')
    expect(svg).toContain('fill="rgba(255,0,0,0.3)"')
    expect(svg).toContain('stroke="rgba(255,0,0,1)"')
    expect(svg).toContain('fill-rule="evenodd"')
    expect(svg).toContain('Z')
    expect(svg.match(/<path /g)?.length).toBe(1)
  })

  test('a text annotation exports as escaped <text>, not a path', () => {
    const at = { x: 5, y: 5 }
    const svg = annotationsToSVG({
      annotations: [
        makeAnn({ text: 'a<b', shape: { type: 'text', start: at, end: at } }),
      ],
      sliceType: SLICE_TYPE.AXIAL,
    })
    expect(svg).toContain('>a&lt;b</text>')
    expect(svg).not.toContain('<path')
    // No region polygons: still exported, as the slice renderer draws it.
    const bare = annotationsToSVG({
      annotations: [
        makeAnn({
          text: 'Hello',
          polygons: [],
          shape: { type: 'text', start: at, end: at },
        }),
      ],
      sliceType: SLICE_TYPE.AXIAL,
    })
    expect(bare).toContain('>Hello</text>')
  })

  test('text the atlas lacks still frames the viewBox, and empty text shows the placeholder', () => {
    const at = { x: 5, y: 5 }
    const svgOf = (text: string) =>
      annotationsToSVG({
        annotations: [
          makeAnn({ text, shape: { type: 'text', start: at, end: at } }),
        ],
        sliceType: SLICE_TYPE.AXIAL,
      })
    // 4 mm text: two CJK glyphs take 1 em each.
    const cjk = svgOf('\u4e2d\u6587')
    expect(cjk).toContain('textLength="8"')
    expect(
      Number(cjk.match(/viewBox="[^ ]+ [^ ]+ ([^ ]+)/)?.[1]),
    ).toBeGreaterThanOrEqual(8)
    expect(svgOf('')).toContain('>Text</text>')
  })

  test('filters by slice type', () => {
    const svg = annotationsToSVG({
      annotations: [makeAnn({ sliceType: SLICE_TYPE.CORONAL })],
      sliceType: SLICE_TYPE.AXIAL,
    })
    expect(svg.match(/<path /g)).toBeNull()
    expect(svg).toContain('viewBox="0 0 1 1"') // empty
  })

  test('filters by slice position within tolerance', () => {
    const anns = [
      makeAnn({ id: 'near', slicePosition: 10 }),
      makeAnn({ id: 'far', slicePosition: 40 }),
    ]
    const svg = annotationsToSVG({
      annotations: anns,
      sliceType: SLICE_TYPE.AXIAL,
      slicePosition: 10,
      tolerance: 1,
    })
    expect(svg.match(/<path /g)?.length).toBe(1)
  })

  test('filters by the anchor the renderer places a shape by', () => {
    const svg = annotationsToSVG({
      annotations: [
        makeAnn({ slicePosition: 0, anchorMM: [0, 0, 10] }),
        makeAnn({
          slicePosition: 10,
          anchorMM: [0, 0, 0],
          style: {
            fillColor: [0, 0, 1, 1],
            strokeColor: [0, 0, 1, 1],
            strokeWidth: 2,
          },
        }),
      ],
      sliceType: SLICE_TYPE.AXIAL,
      slicePosition: 10,
      tolerance: 1,
    })
    expect(svg.match(/<path /g)?.length).toBe(1)
    expect(svg).not.toContain('rgba(0,0,255,1)')
  })

  test('emits a hole subpath for a polygon with holes', () => {
    const withHole = makeAnn({
      polygons: [
        {
          outer: [
            { x: 0, y: 0 },
            { x: 20, y: 0 },
            { x: 20, y: 20 },
            { x: 0, y: 20 },
          ],
          holes: [
            [
              { x: 5, y: 5 },
              { x: 15, y: 5 },
              { x: 15, y: 15 },
            ],
          ],
        },
      ],
    })
    const svg = annotationsToSVG({
      annotations: [withHole],
      sliceType: SLICE_TYPE.AXIAL,
    })
    // Two subpaths (outer + hole) => two 'M' move commands in one path.
    const d = svg.match(/d="([^"]+)"/)?.[1] ?? ''
    expect((d.match(/M /g) ?? []).length).toBe(2)
  })

  test('viewBox frames the geometry (with padding) and flips y', () => {
    const svg = annotationsToSVG({
      annotations: [makeAnn()],
      sliceType: SLICE_TYPE.AXIAL,
      pad: 0,
    })
    // bbox is 0..10 in x and y -> viewBox "0 0 10 10"
    expect(svg).toContain('viewBox="0 0 10 10"')
    // The point (0,0) in mm flips to y=10 (maxY+minY-0).
    expect(svg).toContain('M 0 10')
  })

  test('no annotations yields a valid empty SVG', () => {
    const svg = annotationsToSVG({
      annotations: [],
      sliceType: SLICE_TYPE.AXIAL,
    })
    expect(svg).toContain('<svg')
    expect(svg).toContain('</svg>')
    expect(svg.match(/<path /g)).toBeNull()
  })

  test('omitting sliceType exports every plane, one <g> panel each', () => {
    const svg = annotationsToSVG({
      annotations: [
        makeAnn({ id: 'a', sliceType: SLICE_TYPE.AXIAL }),
        makeAnn({ id: 'c', sliceType: SLICE_TYPE.CORONAL }),
        makeAnn({ id: 's', sliceType: SLICE_TYPE.SAGITTAL }),
      ],
      pad: 0,
    })
    // Every shape lands in the one SVG (the old code kept only annotations[0]'s plane).
    expect(svg.match(/<path /g)?.length).toBe(3)
    expect(svg.match(/<g /g)?.length).toBe(3)
    expect(svg).toContain('data-slice-plane="AXIAL"')
    expect(svg).toContain('data-slice-plane="CORONAL"')
    expect(svg).toContain('data-slice-plane="SAGITTAL"')
  })

  test('panels are laid out left-to-right without overlapping', () => {
    const svg = annotationsToSVG({
      annotations: [
        makeAnn({ id: 'a', sliceType: SLICE_TYPE.AXIAL }),
        makeAnn({ id: 'c', sliceType: SLICE_TYPE.CORONAL }),
      ],
      pad: 0,
    })
    // Each 10mm panel sits at its own x offset; gap = pad*2 = 0 here.
    expect(svg).toContain('transform="translate(0 0)"')
    expect(svg).toContain('transform="translate(10 0)"')
    // viewBox spans both panels horizontally, one panel tall.
    expect(svg).toContain('viewBox="0 0 20 10"')
  })

  test('panels are ordered by slice plane regardless of annotation order', () => {
    const svg = annotationsToSVG({
      annotations: [
        makeAnn({ id: 's', sliceType: SLICE_TYPE.SAGITTAL }),
        makeAnn({ id: 'a', sliceType: SLICE_TYPE.AXIAL }),
      ],
      pad: 0,
    })
    const axial = svg.indexOf('data-slice-plane="AXIAL"')
    const sagittal = svg.indexOf('data-slice-plane="SAGITTAL"')
    expect(axial).toBeGreaterThanOrEqual(0)
    expect(axial).toBeLessThan(sagittal)
  })

  test('an explicit sliceType still restricts to one panel', () => {
    const svg = annotationsToSVG({
      annotations: [
        makeAnn({ id: 'a', sliceType: SLICE_TYPE.AXIAL }),
        makeAnn({ id: 'c', sliceType: SLICE_TYPE.CORONAL }),
      ],
      sliceType: SLICE_TYPE.AXIAL,
    })
    expect(svg.match(/<path /g)?.length).toBe(1)
    expect(svg.match(/<g /g)?.length).toBe(1)
    expect(svg).toContain('data-slice-plane="AXIAL"')
  })

  test('non-finite vertices are dropped, not moved to the origin', () => {
    const svg = annotationsToSVG({
      annotations: [
        makeAnn({
          polygons: [
            {
              outer: [
                { x: 0, y: 0 },
                { x: 10, y: 0 },
                { x: Number.NaN, y: 5 },
                { x: 10, y: 10 },
              ],
              holes: [],
            },
          ],
        }),
      ],
      pad: 0,
    })
    // A NaN in `d` or the viewBox makes the whole document unrenderable.
    expect(svg).not.toContain('NaN')
    expect(svg).not.toContain('Infinity')
    expect(svg).toContain('<path')
    // The bad vertex must not become a real point at the panel origin — that
    // would silently self-intersect the ring and change what evenodd fills.
    const d = svg.match(/d="([^"]+)"/)?.[1] ?? ''
    expect((d.match(/[ML] /g) ?? []).length).toBe(3) // 4 vertices, 1 dropped
  })

  test('a ring of only non-finite vertices emits no path', () => {
    const svg = annotationsToSVG({
      annotations: [
        makeAnn({
          polygons: [
            {
              outer: [
                { x: Number.NaN, y: Number.NaN },
                { x: Number.NaN, y: Number.NaN },
              ],
              holes: [],
            },
          ],
        }),
      ],
      pad: 0,
    })
    // No finite geometry at all -> the valid empty SVG, not a degenerate path.
    expect(svg).toContain('viewBox="0 0 1 1"')
    expect(svg.match(/<path /g)).toBeNull()
  })

  test('a malformed color never serializes as NaN', () => {
    const svg = annotationsToSVG({
      annotations: [
        makeAnn({
          style: {
            fillColor: [Number.NaN, 0, 0, Number.NaN],
            strokeColor: [1, 0, 0, 1],
            strokeWidth: Number.NaN,
          },
        }),
      ],
      pad: 0,
    })
    expect(svg).not.toContain('NaN')
    // Malformed channels clamp to 0; a malformed alpha renders opaque, not invisible.
    expect(svg).toContain('fill="rgba(0,0,0,1)"')
    // A malformed stroke width falls back to SVG's initial value, not 0 (invisible).
    expect(svg).toContain('stroke-width="1"')
  })

  test('a negative pad is clamped, never emitting a negative viewBox', () => {
    const svg = annotationsToSVG({
      annotations: [makeAnn()],
      sliceType: SLICE_TYPE.AXIAL,
      pad: -5,
    })
    // Negative width/viewBox width is invalid per spec: nothing would render.
    expect(svg).toContain('viewBox="0 0 10 10"')
    expect(svg).toContain('width="10"')
    expect(svg).not.toMatch(/(?:width|height)="-/)
    expect(svg).not.toContain('translate(-')
  })

  test('slicePosition without a sliceType is ignored, not applied across planes', () => {
    // A depth is measured along the plane's own axis (z axial, y coronal,
    // x sagittal), so 30 does not mean the same place on two different planes.
    const svg = annotationsToSVG({
      annotations: [
        makeAnn({ id: 'ax', sliceType: SLICE_TYPE.AXIAL, slicePosition: 30 }),
        makeAnn({
          id: 'sa',
          sliceType: SLICE_TYPE.SAGITTAL,
          slicePosition: 30,
        }),
        makeAnn({ id: 'co', sliceType: SLICE_TYPE.CORONAL, slicePosition: 99 }),
      ],
      slicePosition: 30,
      pad: 0,
    })
    // All three export: the depth filter is ignored rather than silently mixing
    // an axial z=30 with a sagittal x=30.
    expect(svg.match(/<path /g)?.length).toBe(3)
  })

  test('slicePosition is honored when a sliceType is given', () => {
    const svg = annotationsToSVG({
      annotations: [
        makeAnn({ id: 'near', slicePosition: 10 }),
        makeAnn({ id: 'far', slicePosition: 40 }),
      ],
      sliceType: SLICE_TYPE.AXIAL,
      slicePosition: 10,
      tolerance: 1,
    })
    expect(svg.match(/<path /g)?.length).toBe(1)
  })

  test('each panel records the mm origin its local coords were shifted from', () => {
    const svg = annotationsToSVG({
      annotations: [makeAnn()],
      sliceType: SLICE_TYPE.AXIAL,
      pad: 0,
    })
    // bbox 0..10; mmX = xLocal + minX, mmY = maxY - yLocal.
    expect(svg).toContain('data-origin-mm="0 10"')
  })
})
