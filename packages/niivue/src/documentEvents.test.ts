import { describe, expect, test } from 'bun:test'
import {
  changePropertyName,
  type SettingsSnapshot,
  settingsChangeEvents,
  snapshotSettings,
} from './documentEvents'
import NiiVue from './index'
import NVModel from './NVModel'

const empty = (): SettingsSnapshot => ({
  scene: {},
  layout: {},
  ui: {},
  volume: {},
  mesh: {},
  draw: {},
  interaction: {},
  annotation: {},
})

describe('changePropertyName', () => {
  test('scene, layout, ui and interaction keys are unprefixed', () => {
    expect(changePropertyName('scene', 'azimuth')).toBe('azimuth')
    expect(changePropertyName('layout', 'isRadiological')).toBe(
      'isRadiological',
    )
    expect(changePropertyName('ui', 'crosshairWidth')).toBe('crosshairWidth')
    expect(changePropertyName('interaction', 'primaryDragMode')).toBe(
      'primaryDragMode',
    )
  })

  test('volume, mesh, draw and annotation keys are prefixed by their group', () => {
    expect(changePropertyName('volume', 'matcap')).toBe('volumeMatcap')
    expect(changePropertyName('mesh', 'xRay')).toBe('meshXRay')
    expect(changePropertyName('draw', 'penValue')).toBe('drawPenValue')
    expect(changePropertyName('annotation', 'isEnabled')).toBe(
      'annotationIsEnabled',
    )
  })

  test('layout.margin is the tileMargin setter', () => {
    expect(changePropertyName('layout', 'margin')).toBe('tileMargin')
  })

  test('every setting change is named after a NiiVue setter', () => {
    const after = snapshotSettings(
      new NiiVue().model as unknown as Parameters<typeof snapshotSettings>[0],
    )
    // Same shape with every leaf changed, so nested objects are diffed per key.
    const perturb = (v: unknown): unknown =>
      typeof v === 'object' && v !== null && !Array.isArray(v)
        ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, perturb(x)]))
        : 'perturbed'
    const before = perturb(after) as SettingsSnapshot
    const hasSetter = (name: string): boolean => {
      for (let o = NiiVue.prototype; o; o = Object.getPrototypeOf(o)) {
        if (Object.getOwnPropertyDescriptor(o, name)?.set) return true
      }
      return false
    }
    const names = settingsChangeEvents(before, after).map((e) => e.property)
    expect(names.length).toBeGreaterThan(100)
    expect(names.filter((n) => !hasSetter(n))).toEqual([])
  })
})

describe('settingsChangeEvents', () => {
  test('reports a changed key under its setter name with the new value', () => {
    const before = empty()
    const after = empty()
    before.layout.isRadiological = false
    after.layout.isRadiological = true
    before.volume.matcap = ''
    after.volume.matcap = 'cortex'
    expect(settingsChangeEvents(before, after)).toEqual([
      { property: 'isRadiological', value: true },
      { property: 'volumeMatcap', value: 'cortex' },
    ])
  })

  test('an unchanged key yields nothing', () => {
    const before = empty()
    const after = empty()
    before.ui.crosshairWidth = 1
    after.ui.crosshairWidth = 1
    expect(settingsChangeEvents(before, after)).toEqual([])
  })

  test('array values compare by content, not identity', () => {
    const before = empty()
    const after = empty()
    before.scene.crosshairPos = [0.5, 0.5, 0.5]
    after.scene.crosshairPos = [0.5, 0.5, 0.5]
    before.ui.crosshairColor = [1, 0, 0, 1]
    after.ui.crosshairColor = [0, 1, 0, 1]
    expect(settingsChangeEvents(before, after)).toEqual([
      { property: 'crosshairColor', value: [0, 1, 0, 1] },
    ])
  })

  test('a nested ui.graph key is named like its graph* setter', () => {
    const before = empty()
    const after = empty()
    before.ui.graph = { lineWidth: 1, lineAlpha: 1 }
    after.ui.graph = { lineWidth: 2, lineAlpha: 1 }
    expect(settingsChangeEvents(before, after)).toEqual([
      { property: 'graphLineWidth', value: 2 },
    ])
  })

  test('annotation.style is reported whole, like its setter', () => {
    const before = empty()
    const after = empty()
    before.annotation.style = { fillColor: [1, 0, 0, 1], strokeWidth: 1 }
    after.annotation.style = { fillColor: [0, 1, 0, 1], strokeWidth: 1 }
    expect(settingsChangeEvents(before, after)).toEqual([
      {
        property: 'annotationStyle',
        value: { fillColor: [0, 1, 0, 1], strokeWidth: 1 },
      },
    ])
  })

  test('a key present on only one side is a change', () => {
    const before = empty()
    const after = empty()
    after.draw.penValue = 3
    expect(settingsChangeEvents(before, after)).toEqual([
      { property: 'drawPenValue', value: 3 },
    ])
  })
})

describe('snapshotSettings', () => {
  test('copies typed arrays and nested objects so later mutation is invisible', () => {
    const model = {
      scene: { crosshairPos: new Float32Array([0.25, 0.5, 0.75]) },
      layout: {},
      ui: { graph: { lineWidth: 1 } },
      volume: {},
      mesh: {},
      draw: {},
      interaction: {},
      annotation: {},
    }
    const snap = snapshotSettings(model)
    model.scene.crosshairPos[0] = 0.9
    model.ui.graph.lineWidth = 5
    expect(snap.scene.crosshairPos).toEqual([0.25, 0.5, 0.75])
    expect(snap.ui.graph).toEqual({ lineWidth: 1 })
  })
})

describe('NVModel flat options', () => {
  test('maps renamed, prefixed, unprefixed, nested, and normalized flat options', () => {
    const model = new NVModel({
      tileMargin: 8,
      layoutInset: [10, 20, 30, 40],
      isRadiological: true,
      sliceAlignment: 'image',
      rotation2D: 90,
      crosshairWidth: 4,
      graphLineWidth: 3,
      graphAutoResetView: false,
      volumeMatcap: 'cortex',
      volumeIllumination: 0.7,
      volumeCinematic: { exposure: 1.5, shadow: 0.4 },
      meshXRay: 0.3,
      meshCrosscutWidth: 5,
      drawPenValue: 4,
      drawIsEnabled: true,
      primaryDragMode: 2,
      isSnapToVoxelCenters: true,
      annotationIsEnabled: true,
      annotationAreaIsGeometric: true,
      annotationTool: 'ellipse',
    })
    expect(model.layout.margin).toBe(8)
    expect(model.layout.inset).toEqual([10, 20, 30, 40])
    expect(model.layout.isRadiological).toBe(true)
    expect(model.layout.sliceAlignment).toBe('image')
    expect(model.layout.rotation2D).toBe(90)
    expect(model.ui.crosshairWidth).toBe(4)
    expect(model.ui.graph.lineWidth).toBe(3)
    expect(model.ui.graph.autoResetView).toBe(false)
    expect(model.volume.matcap).toBe('cortex')
    expect(model.volume.illumination).toBe(0.7)
    expect(model.volume.cinematic.exposure).toBe(1.5)
    expect(model.volume.cinematic.shadow).toBe(0.4)
    expect(model.mesh.xRay).toBe(0.3)
    expect(model.mesh.crosscutWidth).toBe(5)
    expect(model.draw.penValue).toBe(4)
    expect(model.draw.isEnabled).toBe(true)
    expect(model.interaction.primaryDragMode).toBe(2)
    expect(model.interaction.isSnapToVoxelCenters).toBe(true)
    expect(model.annotation.isEnabled).toBe(true)
    expect(model.annotation.isAreaGeometric).toBe(true)
    expect(model.annotation.tool).toBe('ellipse')
  })
})
