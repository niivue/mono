import { describe, expect, test } from 'bun:test'
import { convertLegacyDocument, type LegacyDocument } from './documentLegacy'

const LEGACY: LegacyDocument = {
  sceneData: {
    azimuth: 110,
    elevation: 10,
    crosshairPos: { 0: 0.5, 1: 0.5, 2: 0.6 }, // JSON of a Float32Array
    volScaleMultiplier: 1.43,
    clipPlane: [1, 0, 0, -0.05],
  },
  opts: {
    backColor: [0, 0, 0, 1],
    crosshairColor: [1, 0, 0, 1],
    isColorbar: true,
    isRadiologicalConvention: true,
    sagittalNoseLeft: false,
    isNearestInterpolation: true,
    penValue: 3,
    dragMode: 2,
    someUnknownOpt: 42,
  },
  imageOptionsArray: [
    {
      url: '../images/mni152.nii.gz',
      name: 'mni152',
      colormap: 'gray',
      opacity: 1,
    },
    { name: 'no-url-vol', colormap: 'hot' },
  ],
  encodedImageBlobs: ['XAEA...', 'YWER...'],
  meshesString: JSON.stringify([
    { url: 'brain.mz3', name: 'brain', opacity: 0.5 },
  ]),
  encodedDrawingBlob: null,
}

describe('convertLegacyDocument', () => {
  const { doc, warnings } = convertLegacyDocument(
    LEGACY,
    '2026-07-08T00:00:00Z',
  )

  test('stamps the current version + created', () => {
    expect(doc.version).toBe(11)
    expect(doc.created).toBe('2026-07-08T00:00:00Z')
  })

  test('maps sceneData to scene (volScaleMultiplier -> scaleMultiplier)', () => {
    expect(doc.scene?.azimuth).toBe(110)
    expect(doc.scene?.crosshairPos).toBeUndefined()
    expect(doc.legacyCrosshairPos).toEqual([0.5, 0.5, 0.6])
    expect(doc.scene?.scaleMultiplier).toBe(1.43)
    expect(
      convertLegacyDocument({ imageOptionsArray: [{ url: 'base.nii' }] }).doc
        .legacyCrosshairPos,
    ).toEqual([0.5, 0.5, 0.5])
    expect(
      convertLegacyDocument({
        ...LEGACY,
        imageOptionsArray: [{}, { url: 'overlay.nii' }],
      }).doc.legacyCrosshairPos,
    ).toBeUndefined()
  })

  test('maps opts into the right groups (and colors onto scene)', () => {
    expect(doc.scene?.backgroundColor).toEqual([0, 0, 0, 1])
    expect(doc.ui?.crosshairColor).toEqual([1, 0, 0, 1])
    expect(doc.ui?.isColorbarVisible).toBe(true)
    expect(doc.layout?.isRadiological).toBe(true)
    expect(doc.layout?.isSagittalNoseLeft).toBe(false)
    expect(doc.volume?.isNearestInterpolation).toBe(true)
    expect(doc.draw?.penValue).toBe(3)
    expect(doc.interaction?.primaryDragMode).toBe(2)
  })

  test('links volumes by URL and skips URL-less ones (with a warning)', () => {
    expect(doc.volumes?.length).toBe(1)
    expect(doc.volumes?.[0]).toEqual({
      url: '../images/mni152.nii.gz',
      name: 'mni152',
      colormap: 'gray',
      opacity: 1,
    })
    expect(doc.volumes?.[0].data).toBeUndefined() // linked, not embedded
    expect(warnings.some((w) => w.includes('no-url-vol'))).toBe(true)
  })

  test('links meshes by URL', () => {
    expect(doc.meshes).toEqual([
      { url: 'brain.mz3', name: 'brain', opacity: 0.5 },
    ])
  })

  test('classic sagittalNoseLeft: an explicit value is kept; missing is classic default (nose right)', () => {
    const convert = (opts: Record<string, unknown>) =>
      convertLegacyDocument({ opts }).doc.layout?.isSagittalNoseLeft
    expect(
      convert({ isRadiologicalConvention: true, sagittalNoseLeft: true }),
    ).toBe(true)
    expect(
      convert({ isRadiologicalConvention: false, sagittalNoseLeft: true }),
    ).toBe(true)
    expect(convert({ isRadiologicalConvention: true })).toBe(false)
    // neurological + missing: following radiological already gives nose right
    expect(convert({ isRadiologicalConvention: false })).toBeUndefined()
    expect(convert({})).toBeUndefined()
  })

  test('classic isCornerOrientationText picks the orientation text position', () => {
    const convert = (opts: Record<string, unknown>) =>
      convertLegacyDocument({ opts }).doc.ui?.orientationTextPosition
    expect(convert({ isCornerOrientationText: true })).toBe('corner')
    expect(convert({ isCornerOrientationText: false })).toBe('edges')
    expect(convert({})).toBeUndefined()
    const { warnings } = convertLegacyDocument({
      opts: { isCornerOrientationText: true },
    })
    expect(warnings.some((w) => w.includes('isCornerOrientationText'))).toBe(
      false,
    )
  })

  test('classic isSliceMM picks the slice alignment', () => {
    const convert = (opts: Record<string, unknown>) =>
      convertLegacyDocument({ opts })
    const { doc, warnings } = convert({ isSliceMM: false })
    expect(doc.layout?.sliceAlignment).toBe('image')
    expect(warnings.some((w) => w.includes('isSliceMM'))).toBe(false)
    expect(convert({ isSliceMM: true }).doc.layout?.sliceAlignment).toBe(
      'world',
    )
    // A missing key means classic's default, false
    expect(convert({}).doc.layout?.sliceAlignment).toBe('image')
  })

  test('reports unmapped opts + the clip plane', () => {
    expect(warnings.some((w) => w.includes('someUnknownOpt'))).toBe(true)
    expect(warnings.some((w) => w.includes('clipPlane'))).toBe(true)
  })
})

describe('convertLegacyDocument: mesh colour, shader and layers', () => {
  const convert = (meshes: unknown[]) =>
    convertLegacyDocument({ meshesString: JSON.stringify(meshes) })

  test('keeps a scalar-overlay layer with its colormap, window and opacity', () => {
    const { doc, warnings } = convert([
      {
        url: 'lh.white',
        name: 'lh.white',
        layers: [
          {
            url: 'lh.curv',
            name: 'curv',
            colormap: 'nih',
            cal_min: -0.75,
            cal_max: 0.75,
            opacity: 0.8,
            useNegativeCmap: false,
          },
        ],
      },
    ])
    expect(doc.meshes?.[0].layers).toEqual([
      {
        url: 'lh.curv',
        name: 'curv',
        colormap: 'nih',
        calMin: -0.75,
        calMax: 0.75,
        opacity: 0.8,
      },
    ])
    expect(warnings).toEqual([])
  })

  test('useNegativeCmap becomes a named negative colormap', () => {
    const { doc } = convert([
      {
        url: 'a.mz3',
        layers: [
          { url: 'x.curv', useNegativeCmap: true },
          { url: 'y.curv', useNegativeCmap: true, colormapNegative: 'cool' },
        ],
      },
    ])
    expect(doc.meshes?.[0].layers?.[0].colormapNegative).toBe('winter')
    expect(doc.meshes?.[0].layers?.[1].colormapNegative).toBe('cool')
  })

  test('maps rgba255 to a 0..1 color', () => {
    const { doc } = convert([{ url: 'a.mz3', rgba255: [255, 255, 0, 255] }])
    expect(doc.meshes?.[0].color).toEqual([1, 1, 0, 1])
  })

  test('maps meshShaderIndex to a shader name; unknown indices warn', () => {
    const { doc, warnings } = convert([
      { url: 'a.mz3', meshShaderIndex: 14 },
      { url: 'b.mz3', name: 'b', meshShaderIndex: 3 },
      { url: 'c.mz3' },
      { url: 'd.mz3', meshShaderIndex: 2 },
    ])
    expect(doc.meshes?.[0].shaderType).toBe('crosscut')
    expect(doc.meshes?.[1].shaderType).toBe('phong')
    expect(doc.meshes?.[2].shaderType).toBeUndefined() // absent -> loader default
    expect(doc.meshes?.[3].shaderType).toBe('harmonics')
    expect(warnings).toEqual([
      'mesh "b": meshShaderIndex 3 has no equivalent — using \'phong\'',
    ])
  })

  test('skips a layer without a URL, with a warning, and keeps the mesh', () => {
    const { doc, warnings } = convert([
      {
        url: 'a.mz3',
        name: 'a',
        layers: [{ colormap: 'hot', values: [1, 2, 3] }],
      },
    ])
    expect(doc.meshes?.[0]).toEqual({ url: 'a.mz3', name: 'a' })
    expect(
      warnings.some((w) => w.includes('mesh "a": a layer has no URL')),
    ).toBe(true)
  })

  test('keeps the classic customData string', () => {
    const custom = convertLegacyDocument({ ...LEGACY, customData: 'hello' })
    expect(custom.doc.customData).toBe('hello')
    expect(convertLegacyDocument(LEGACY).doc.customData).toBeUndefined()
  })
})
