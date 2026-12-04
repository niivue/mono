import { describe, expect, it } from 'bun:test'

import NiiVue from '@niivue/niivue'

import {
  coerceSetting,
  DRAG_MODES,
  findSetting,
  OVERLAY_ALPHA_BLENDS,
  OVERLAY_COLOR_BLENDS,
  RENDER_MODES,
  readSetting,
  SETTINGS,
  type Setting,
  settingChoices,
} from './settings'

const named = (name: string): Setting => {
  const setting = findSetting(name)
  if (!setting) throw new Error(`no setting ${name}`)
  return setting
}

describe('the settings table', () => {
  it('names each setting once, with a kind and a description', () => {
    const names = SETTINGS.map((s) => s.name)
    expect(new Set(names).size).toBe(names.length)
    for (const setting of SETTINGS) {
      expect(setting.description.length).toBeGreaterThan(0)
      if (setting.kind === 'enum' || setting.kind === 'choice')
        expect(settingChoices(setting).length).toBeGreaterThan(0)
    }
    expect(findSetting('nope')).toBeUndefined()
    expect(findSetting('crosshairWidth')?.kind).toBe('number')
  })

  it('takes a switch as a boolean or its word', () => {
    const setting = named('annotationIsEnabled')
    expect(coerceSetting(setting, true)).toBe(true)
    expect(coerceSetting(setting, 'false')).toBe(false)
    expect(() => coerceSetting(setting, 'yes')).toThrow(
      'annotationIsEnabled must be true or false.',
    )
  })

  it('refuses a negative layout inset (#494)', () => {
    const setting = named('layoutInset')
    expect(coerceSetting(setting, [10, 0, 0, 0])).toEqual([10, 0, 0, 0])
    expect(() => coerceSetting(setting, [-1, 0, 0, 0])).toThrow('at least 0')
  })

  it('takes null as the number JSON cannot carry, where a setting has one (#493)', () => {
    expect(coerceSetting(named('meshThicknessOn2D'), null)).toBe(
      Number.POSITIVE_INFINITY,
    )
    expect(() => coerceSetting(named('crosshairWidth'), null)).toThrow(
      'crosshairWidth must be a number.',
    )
  })

  it('keeps a number within its bounds and an integer whole', () => {
    const width = named('crosshairWidth')
    expect(coerceSetting(width, '2.5')).toBe(2.5)
    expect(() => coerceSetting(width, -1)).toThrow(
      'crosshairWidth must be at least 0.',
    )
    expect(() => coerceSetting(width, 'wide')).toThrow(
      'crosshairWidth must be a number.',
    )
    expect(() => coerceSetting(width, '')).toThrow('must be a number')
    const label = named('annotationActiveLabel')
    expect(coerceSetting(label, 3)).toBe(3)
    expect(() => coerceSetting(label, 1.5)).toThrow(
      'annotationActiveLabel must be a whole number.',
    )
  })

  it('fills a colour out to four channels and refuses one out of range', () => {
    const setting = named('backgroundColor')
    expect(coerceSetting(setting, [0, 0.5, 1])).toEqual([0, 0.5, 1, 1])
    expect(coerceSetting(setting, ['1', '1', '1', '0.5'])).toEqual([
      1, 1, 1, 0.5,
    ])
    expect(() => coerceSetting(setting, [2, 0, 0])).toThrow(
      'backgroundColor must be a colour',
    )
    expect(() => coerceSetting(setting, 'red')).toThrow('must be a colour')
    const perAxis = named('crosshairColorPerAxis')
    expect(
      coerceSetting(perAxis, [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1, 0.5],
      ]),
    ).toEqual([
      [1, 0, 0, 1],
      [0, 1, 0, 1],
      [0, 0, 1, 0.5],
    ])
    expect(() => coerceSetting(perAxis, [1, 0, 0])).toThrow(
      'crosshairColorPerAxis must be a colour',
    )
  })

  it('turns an enum name into NiiVue number and back', () => {
    const setting = named('primaryDragMode')
    expect(coerceSetting(setting, 'pan')).toBe(DRAG_MODES.pan)
    expect(coerceSetting(setting, 3)).toBe(3)
    expect(coerceSetting(setting, '3')).toBe(3)
    expect(() => coerceSetting(setting, 'fly')).toThrow(
      `primaryDragMode must be one of ${Object.keys(DRAG_MODES).join(', ')}.`,
    )
    expect(() => coerceSetting(setting, 99)).toThrow('must be one of')
    expect(readSetting(setting, 3)).toBe('pan')
    expect(readSetting(setting, 99)).toBe(99)
    expect(settingChoices(setting)).toEqual(Object.keys(DRAG_MODES))
  })

  it('names the overlay blend modes as NiiVue numbers them', () => {
    const alpha = named('volumeOverlayAlphaBlend')
    expect(settingChoices(alpha)).toEqual(['max', 'additive', 'union'])
    expect(coerceSetting(alpha, 'additive')).toBe(OVERLAY_ALPHA_BLENDS.additive)
    expect(readSetting(alpha, 2)).toBe('union')
    expect(() => coerceSetting(alpha, 'screen')).toThrow(
      'volumeOverlayAlphaBlend must be one of max, additive, union.',
    )
    const colour = named('volumeOverlayColorBlend')
    expect(settingChoices(colour)).toEqual(['additive', 'mean', 'over', 'max'])
    expect(coerceSetting(colour, 'max')).toBe(3)
    expect(coerceSetting(colour, 'mean')).toBe(OVERLAY_COLOR_BLENDS.mean)
    expect(readSetting(colour, 0)).toBe('additive')
    // The channel stack is the other half of fluorescence-style fusion.
    const stack = named('volumeIsChannelStack')
    expect(stack.kind).toBe('boolean')
    expect(coerceSetting(stack, 'true')).toBe(true)
  })

  it('takes a choice only as one of its words', () => {
    const setting = named('wheelZoomAnchor')
    expect(coerceSetting(setting, 'pointer')).toBe('pointer')
    expect(() => coerceSetting(setting, 'mouse')).toThrow(
      'wheelZoomAnchor must be one of crosshair, pointer.',
    )
    expect(settingChoices(setting)).toEqual(['crosshair', 'pointer'])
  })

  it('takes text as text', () => {
    const setting = named('placeholderText')
    expect(coerceSetting(setting, 'Drop a file')).toBe('Drop a file')
    expect(() => coerceSetting(setting, 5)).toThrow(
      'placeholderText must be text.',
    )
  })

  it('takes a vector as exactly its length of numbers, and mm or null', () => {
    const vec3: Setting = { name: 'v', kind: 'vec3', description: '' }
    expect(coerceSetting(vec3, [1, '2', 3])).toEqual([1, 2, 3])
    expect(() => coerceSetting(vec3, [1, 2])).toThrow('v must be 3 numbers.')
    const mm: Setting = { name: 'm', kind: 'mm-or-null', description: '' }
    expect(coerceSetting(mm, null)).toBeNull()
    expect(coerceSetting(mm, [1, 2, 3])).toEqual([1, 2, 3])
    expect(() => coerceSetting(mm, [1])).toThrow(
      'm must be three numbers in millimetres, or null.',
    )
  })

  it('reads a typed array as plain numbers', () => {
    const setting = named('backgroundColor')
    expect(readSetting(setting, new Float32Array([0, 0.5, 1, 1]))).toEqual([
      0, 0.5, 1, 1,
    ])
    const perAxis = named('crosshairColorPerAxis')
    expect(
      readSetting(perAxis, [new Float32Array([1, 0, 0, 1]), [0, 1, 0, 1]]),
    ).toEqual([
      [1, 0, 0, 1],
      [0, 1, 0, 1],
    ])
    expect(readSetting(named('crosshairWidth'), 2)).toBe(2)
  })

  it('takes the cinematic render mode by name', () => {
    const mode = named('volumeRenderMode')
    expect(coerceSetting(mode, 'cinematic')).toBe(RENDER_MODES.cinematic)
    expect(readSetting(mode, 3)).toBe('cinematic')
  })

  it('takes an object as any of its fields, each checked as a setting', () => {
    const setting = named('volumeCinematic')
    expect(setting.kind).toBe('object')
    expect(
      coerceSetting(setting, { exposure: '1.5', labelMode: 'only' }),
    ).toEqual({ exposure: 1.5, labelMode: 'only' })
    expect(() => coerceSetting(setting, { fog: 1 })).toThrow(
      'volumeCinematic has no field fog: it has lightElevation,',
    )
    expect(() => coerceSetting(setting, { labelMode: 'all' })).toThrow(
      'volumeCinematic.labelMode must be one of only, unlabeled, none.',
    )
    expect(() => coerceSetting(setting, { shadow: -1 })).toThrow(
      'volumeCinematic.shadow must be at least 0.',
    )
    expect(() => coerceSetting(setting, { maxFrames: 1.5 })).toThrow(
      'volumeCinematic.maxFrames must be a whole number.',
    )
    expect(() => coerceSetting(setting, { ao: Number.NaN })).toThrow(
      'volumeCinematic.ao must be a number.',
    )
    expect(() => coerceSetting(setting, [1])).toThrow(
      'volumeCinematic must be an object of any of',
    )
    const held = { exposure: 1 }
    const read = readSetting(setting, held)
    expect(read).toEqual(held)
    expect(read).not.toBe(held)
  })
})

describe('the bounds of a number', () => {
  it('are the bounds NiiVue clamps it to', () => {
    const nv = new NiiVue({ backend: 'webgl2' }) as unknown as Record<
      string,
      unknown
    >
    nv.drawScene = () => {} // no requestAnimationFrame under bun test
    const numeric = (s: Setting) => s.kind === 'number' || s.kind === 'integer'
    const drifts = new Set<string>() // near and far probes may hit the same drift
    const check = (
      label: string,
      setting: Setting,
      set: (v: number) => unknown,
    ) => {
      if (setting.nullAs !== undefined) return
      // Far probes catch clamps beyond the near ones and unbounded schema sides.
      for (const v of [-2, -1e9, 1000, 1e9]) {
        const side = v < 0 ? 'min' : 'max'
        const bound = setting[side]
        const got = set(v)
        if (got !== v && got !== bound) drifts.add(`${label} ${side} ${got}`)
        // NiiVue bounds the cinematic fields below only (clampCinematicOptions).
        const rejected = bound !== undefined && (v < 0 ? v < bound : v > bound)
        if (got === v && rejected && label.includes('.'))
          drifts.add(`${label} ${side} none`)
      }
    }
    for (const setting of SETTINGS) {
      if (numeric(setting))
        check(setting.name, setting, (v) => {
          nv[setting.name] = v
          return nv[setting.name]
        })
      for (const field of setting.fields ?? [])
        if (numeric(field))
          check(`${setting.name}.${field.name}`, field, (v) => {
            nv[setting.name] = { [field.name]: v }
            return (nv[setting.name] as Record<string, unknown>)[field.name]
          })
    }
    expect([...drifts]).toEqual([])
  })
})
