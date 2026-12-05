import { describe, expect, it, mock } from 'bun:test'
import { CALL_TIMEOUT_MS } from '../protocol'
import { type AppSocket, Bridge } from '../server/bridge'
import { baseView, hostOf } from '../testing/fake-view'
import {
  bindControls,
  type PageAction,
  resolveBinding,
  WRITE_WAIT_MS,
} from './bindings'
import { controlHandlers, memoryControls } from './controls'
import { dataPalette } from './data'
import { coreHandlers } from './scene'
import { settingHandlers } from './settings'
import type {
  MeshLayerUpdate,
  MeshUpdate,
  ShownMesh,
  ShownVolume,
  View,
  VolumeUpdate,
} from './view'

/** A view with a setting of each kind a control holds, a view layout and two volumes. */
function settingsView(): View & Record<string, unknown> {
  const volumes: ShownVolume[] = [
    {
      name: 'mni152.nii.gz',
      opacity: 1,
      colormap: 'gray',
      calMin: 10,
      calMax: 80,
      globalMin: 0,
      globalMax: 100,
    },
    { name: 'overlay.nii.gz', opacity: 0.5, colormap: 'warm' },
  ]
  const view = baseView({
    volumes,
    colormaps: ['gray', 'warm', 'cool'],
    sliceType: 4,
    multiplanarType: 0,
    isRadiological: false,
    setVolume: mock((index: number, update: VolumeUpdate) => {
      Object.assign(volumes[index], update)
    }),
  })
  const settings = {
    gamma: 1,
    is3DCrosshairVisible: true,
    crosshairColor: new Float32Array([1, 0, 0, 0.5]),
    primaryDragMode: 1,
    drawPenSize: 1,
    volumeIllumination: 0,
    volumePaqdUniforms: [0, 0, 0, 0],
    volumeCinematic: { exposure: 1 },
  }
  return Object.assign(view, settings) as unknown as View &
    Record<string, unknown>
}

/** A view's volumes, to change as a load, a removal or a reorder would. */
function loaded(view: View): ShownVolume[] {
  return view.volumes as ShownVolume[]
}

function setup(actions: Record<string, PageAction> = {}) {
  const view = settingsView()
  const memory = memoryControls()
  const onError = mock((_error: Error) => {})
  const controls = bindControls(memory, { view, actions, onError })
  const host = hostOf(view)
  host.controls = controls
  const { add_control, set_control, remove_control } = controlHandlers(host)
  return {
    view,
    memory,
    controls,
    host,
    onError,
    add_control,
    set_control,
    remove_control,
  }
}

type Reported = { control: Record<string, unknown> }

describe('bindControls: binding a control', () => {
  it('starts a bound control at the value it drives, with its range', () => {
    const { add_control } = setup()
    const got = add_control({
      id: 'g',
      kind: 'slider',
      x: 0,
      y: 0,
      bind: 'gamma',
    }) as Reported
    expect(got.control).toMatchObject({
      value: 1,
      min: 0.1,
      max: 10,
      bind: 'gamma',
    })
  })

  it('fills a select with the choices an enum setting has', () => {
    const { add_control } = setup()
    const got = add_control({
      id: 'drag',
      kind: 'select',
      x: 0,
      y: 0,
      bind: 'primaryDragMode',
    }) as Reported
    expect(got.control.value).toBe('contrast')
    const ids = (got.control.options as Array<{ id: string }>).map((o) => o.id)
    expect(ids).toContain('pan')
    expect(ids).toContain('crosshair')
  })

  it('takes an integer setting a whole step at a time', () => {
    const { add_control } = setup()
    const got = add_control({
      id: 'pen',
      kind: 'number',
      x: 0,
      y: 0,
      bind: 'drawPenSize',
    }) as Reported
    expect(got.control).toMatchObject({ value: 1, min: 1, step: 1 })
  })

  it('reads a colour as plain numbers, without alpha when the control has none', () => {
    const { add_control } = setup()
    const got = add_control({
      id: 'c',
      kind: 'color',
      x: 0,
      y: 0,
      bind: 'crosshairColor',
    }) as Reported
    expect(got.control.value).toEqual([1, 0, 0])
  })

  it('sets what it drives when the agent gives a value', () => {
    const { add_control, view } = setup()
    add_control({
      id: 'g',
      kind: 'slider',
      x: 0,
      y: 0,
      bind: 'gamma',
      max: 4,
      value: 2.5,
    })
    expect(view.gamma).toBe(2.5)
  })

  it('declines a kind that cannot hold what the target takes', () => {
    const { add_control, controls } = setup()
    expect(() =>
      add_control({ id: 't', kind: 'toggle', x: 0, y: 0, bind: 'gamma' }),
    ).toThrow('gamma takes a number, which a toggle does not hold')
    expect(() =>
      add_control({ id: 'b', kind: 'button', x: 0, y: 0, bind: 'gamma' }),
    ).toThrow('only be bound to an action')
    expect(controls.list()).toHaveLength(0)
  })

  it('declines options a setting does not take', () => {
    const { add_control } = setup()
    expect(() =>
      add_control({
        id: 'drag',
        kind: 'segmented',
        x: 0,
        y: 0,
        options: ['pan', 'scribble'],
        bind: 'primaryDragMode',
      }),
    ).toThrow('scribble is not among them')
  })

  it('declines what it cannot reach, saying what a bind may name', () => {
    const { add_control } = setup()
    expect(() =>
      add_control({ id: 'x', kind: 'slider', x: 0, y: 0, bind: 'nope' }),
    ).toThrow('volume.<index>.<property>')
    expect(() =>
      add_control({
        id: 'x',
        kind: 'text',
        x: 0,
        y: 0,
        bind: 'volumePaqdUniforms',
      }),
    ).toThrow('which no control holds')
    expect(() =>
      add_control({
        id: 'x',
        kind: 'slider',
        x: 0,
        y: 0,
        bind: 'volumeCinematic',
      }),
    ).toThrow(
      'volumeCinematic takes an object of fields, which no control holds.',
    )
    expect(() =>
      add_control({
        id: 'x',
        kind: 'slider',
        x: 0,
        y: 0,
        bind: 'volume.5.opacity',
      }),
    ).toThrow('There is no volume 5')
    expect(() =>
      add_control({ id: 'x', kind: 'button', x: 0, y: 0, bind: 'action.go' }),
    ).toThrow('offers no actions')
  })

  it('leaves the target as it was when the value given is bad', () => {
    const { add_control, view, controls } = setup()
    expect(() =>
      add_control({
        id: 'drag',
        kind: 'select',
        x: 0,
        y: 0,
        bind: 'primaryDragMode',
        value: 'scribble',
      }),
    ).toThrow()
    expect(view.primaryDragMode).toBe(1)
    expect(controls.list()).toHaveLength(0)
  })
})

describe('bindControls: the view and volumes', () => {
  it('binds the slice type to a segmented row by name', () => {
    const { add_control, memory, view } = setup()
    const got = add_control({
      id: 'slice',
      kind: 'segmented',
      x: 0,
      y: 0,
      bind: 'view.slice',
    }) as Reported
    expect(got.control.value).toBe('render')
    memory.simulate({ id: 'slice', type: 'change', value: 'axial' })
    expect(view.sliceType).toBe(0)
  })

  it('binds a volume property, with its range from the volume', () => {
    const { add_control, memory, view } = setup()
    const got = add_control({
      id: 'max',
      kind: 'slider',
      x: 0,
      y: 0,
      bind: 'volume.0.cal_max',
    }) as Reported
    expect(got.control).toMatchObject({ value: 80, min: 0, max: 100 })
    memory.simulate({ id: 'max', type: 'input', value: 60 })
    expect(view.setVolume).toHaveBeenCalledWith(0, { calMax: 60 })
    expect(view.volumes[0].calMax).toBe(60)
  })

  it('refuses a volume window end that would cross the other end', () => {
    const { add_control, memory, view, onError } = setup()
    add_control({
      id: 'lo',
      kind: 'slider',
      x: 0,
      y: 0,
      bind: 'volume.0.cal_min',
    })
    const before = memory.list().find((c) => c.id === 'lo')?.value
    memory.simulate({ id: 'lo', type: 'change', value: 90 })
    expect(view.setVolume).not.toHaveBeenCalled()
    // The refused value does not stay on the control.
    expect(memory.list().find((c) => c.id === 'lo')?.value).toBe(before)
    expect(onError.mock.calls[0]?.[0].message).toBe(
      'volume.0.cal_min cannot be 90: cal_min (90) must not be above cal_max (80).',
    )
  })

  it('binds a lazily fetched time axis through its frame source', () => {
    const { add_control, memory, view } = setup()
    Object.assign(loaded(view)[1], {
      nFrame4D: 1,
      frame4D: 0,
      frameSource: { count: 8, frame: 3 },
    })
    const got = add_control({
      id: 't',
      kind: 'slider',
      x: 0,
      y: 0,
      bind: 'volume.1.frame',
    }) as Reported
    expect(got.control).toMatchObject({ value: 3, min: 0, max: 7 })
    memory.simulate({ id: 't', type: 'change', value: 5 })
    expect(view.setVolume).toHaveBeenLastCalledWith(1, { frame4D: 5 })
  })

  it('gives a negative window end the same slider range as cal_min', () => {
    const { add_control } = setup()
    const got = add_control({
      id: 'neg',
      kind: 'slider',
      x: 0,
      y: 0,
      bind: 'volume.0.cal_min_neg',
    }) as Reported
    expect(got.control).toMatchObject({ min: 0, max: 100 })
  })

  it('offers the colormaps for a volume colormap', () => {
    const { add_control, memory, view } = setup()
    const got = add_control({
      id: 'cm',
      kind: 'select',
      x: 0,
      y: 0,
      bind: 'volume.1.colormap',
    }) as Reported
    expect(got.control.value).toBe('warm')
    expect(
      (got.control.options as Array<{ id: string }>).map((o) => o.id),
    ).toEqual(['gray', 'warm', 'cool'])
    memory.simulate({ id: 'cm', type: 'change', value: 'cool' })
    expect(view.volumes[1].colormap).toBe('cool')
  })

  it('stops driving a volume that another has taken the index of', () => {
    const { add_control, memory, view, onError } = setup()
    add_control({
      id: 'o',
      kind: 'slider',
      x: 0,
      y: 0,
      bind: 'volume.1.opacity',
    })
    loaded(view).reverse()
    memory.simulate({ id: 'o', type: 'change', value: 0.2 })
    expect(view.setVolume).not.toHaveBeenCalled()
    expect(view.volumes.map((v) => v.opacity)).toEqual([0.5, 1])
    expect(onError.mock.calls[0][0].message).toContain(
      'Volume 1 is now mni152.nii.gz, not the one this control was bound to. Bind it again.',
    )
  })

  it('stops driving a volume once it is removed', () => {
    const { add_control, memory, view, onError } = setup()
    add_control({
      id: 'o',
      kind: 'slider',
      x: 0,
      y: 0,
      bind: 'volume.1.opacity',
    })
    loaded(view).pop()
    memory.simulate({ id: 'o', type: 'change', value: 0.2 })
    expect(view.setVolume).not.toHaveBeenCalled()
    expect(onError.mock.calls[0][0].message).toBe(
      'Volume 1 is no longer loaded.',
    )
  })

  it('keeps the last value of a volume property once its volume is replaced', () => {
    const { add_control, view, host } = setup()
    add_control({
      id: 'cm',
      kind: 'select',
      x: 0,
      y: 0,
      bind: 'volume.1.colormap',
    })
    // Loaded again at its index from the same source, drawn another way.
    loaded(view)[1] = { ...view.volumes[1], colormap: 'cool' }
    const { list_controls } = controlHandlers(host)
    const listed = list_controls({}) as {
      controls: Array<{ id: string; value: unknown }>
    }
    expect(listed.controls.find((c) => c.id === 'cm')?.value).toBe('warm')
  })
})

describe('bindControls: spreading a volume', () => {
  /** The settings view, able to tile a volume into bricks and spread them. */
  function spreadable() {
    const parts = setup()
    const view = parts.view
    Object.assign(view, {
      setVolumeChunkGrid: mock(
        async (index: number, grid: [number, number, number] | null) => {
          view.volumes[index].chunkPlan = grid ? { gridDims: grid } : undefined
        },
      ),
      setVolumeChunkExplode: mock(
        (
          index: number,
          explode: {
            enabled?: boolean
            scale?: [number, number, number]
          } | null,
        ) => {
          view.volumes[index].chunkExplode = explode
        },
      ),
    })
    return parts
  }

  it('binds a slider to how far a volume is spread, tiling it first', async () => {
    const { add_control, memory, view } = spreadable()
    const got = add_control({
      id: 'spread',
      kind: 'slider',
      x: 0,
      y: 0,
      bind: 'volume.0.spread',
    }) as Reported
    expect(got.control).toMatchObject({ value: 1, min: 1, max: 4 })
    memory.simulate({ id: 'spread', type: 'input', value: 2 })
    await Bun.sleep(0)
    expect(view.setVolumeChunkGrid).toHaveBeenCalledWith(0, [3, 3, 3])
    expect(view.volumes[0].chunkExplode).toEqual({
      enabled: true,
      scale: [2, 2, 2],
    })
    memory.simulate({ id: 'spread', type: 'input', value: 1 })
    await Bun.sleep(0)
    expect(view.volumes[0].chunkExplode).toBeNull()
    expect(view.setVolumeChunkGrid).toHaveBeenCalledTimes(1)
  })

  it('stops spreading a volume that another has taken the index of', async () => {
    const { add_control, memory, view, onError } = spreadable()
    add_control({
      id: 's',
      kind: 'slider',
      x: 0,
      y: 0,
      bind: 'volume.0.spread',
    })
    loaded(view).reverse()
    memory.simulate({ id: 's', type: 'change', value: 2 })
    await Bun.sleep(0)
    expect(view.setVolumeChunkGrid).not.toHaveBeenCalled()
    expect(onError.mock.calls[0][0].message).toContain('Bind it again')
  })

  it('starts at the spread a volume already has, keeping its bricks', async () => {
    const { add_control, memory, view } = spreadable()
    view.volumes[0].chunkPlan = { gridDims: [9, 9, 9] }
    view.volumes[0].chunkExplode = { enabled: true, scale: [2, 2, 2] }
    const got = add_control({
      id: 'spread',
      kind: 'slider',
      x: 0,
      y: 0,
      bind: 'volume.0.spread',
    }) as Reported
    expect(got.control.value).toBe(2)
    memory.simulate({ id: 'spread', type: 'input', value: 3 })
    await Bun.sleep(0)
    expect(view.setVolumeChunkGrid).not.toHaveBeenCalled()
    expect(view.volumes[0].chunkExplode).toEqual({
      enabled: true,
      scale: [3, 3, 3],
    })
  })

  it('keeps the latest spread when the slider moves while the bricks upload', async () => {
    for (const [last, expected] of [
      [3, { enabled: true, scale: [3, 3, 3] }],
      [1, null],
    ] as const) {
      const { add_control, memory, view } = spreadable()
      // As NiiVue does: the plan is made at once, the upload finishes later.
      let uploaded = () => {}
      view.setVolumeChunkGrid = mock(
        (index: number, grid: [number, number, number] | null) => {
          const volume = view.volumes[index]
          volume.chunkPlan = grid ? { gridDims: grid } : undefined
          // NiiVue clears the spread with the bricks.
          if (!grid) volume.chunkExplode = undefined
          return new Promise<void>((resolve) => {
            uploaded = resolve
          })
        },
      )
      add_control({
        id: 'spread',
        kind: 'slider',
        x: 0,
        y: 0,
        bind: 'volume.0.spread',
      })
      memory.simulate({ id: 'spread', type: 'input', value: 2 })
      await Bun.sleep(0)
      memory.simulate({ id: 'spread', type: 'input', value: last })
      await Bun.sleep(0)
      expect(view.volumes[0].chunkExplode).toEqual(expected)
      uploaded()
      await Bun.sleep(0)
      expect(view.volumes[0].chunkExplode).toEqual(expected)
      expect(view.setVolumeChunkGrid).toHaveBeenCalledTimes(1)
    }
  })

  it('keeps the latest spread when two controls of one volume write while the bricks upload', async () => {
    for (const [last, expected] of [
      [3, { enabled: true, scale: [3, 3, 3] }],
      [1, null],
    ] as const) {
      const { add_control, memory, view } = spreadable()
      let uploaded = () => {}
      view.setVolumeChunkGrid = mock(
        (index: number, grid: [number, number, number] | null) => {
          const volume = view.volumes[index]
          volume.chunkPlan = grid ? { gridDims: grid } : undefined
          // NiiVue clears the spread with the bricks.
          if (!grid) volume.chunkExplode = undefined
          return new Promise<void>((resolve) => {
            uploaded = resolve
          })
        },
      )
      add_control({
        id: 'slider',
        kind: 'slider',
        x: 0,
        y: 0,
        bind: 'volume.0.spread',
      })
      add_control({
        id: 'field',
        kind: 'number',
        x: 0,
        y: 40,
        bind: 'volume.0.spread',
      })
      memory.simulate({ id: 'slider', type: 'input', value: 2 })
      await Bun.sleep(0)
      memory.simulate({ id: 'field', type: 'change', value: last })
      await Bun.sleep(0)
      expect(view.volumes[0].chunkExplode).toEqual(expected)
      // The slider's write resumes after the upload, and must stand down.
      uploaded()
      await Bun.sleep(0)
      expect(view.volumes[0].chunkExplode).toEqual(expected)
    }
  })

  describe('keeps the latest spread when a control and set_volume overlap', () => {
    /** The spreadable view, its first tiling held until `uploaded` runs. */
    function held() {
      const parts = spreadable()
      const { view } = parts
      const release: Array<() => void> = []
      view.setVolumeChunkGrid = mock(
        (index: number, grid: [number, number, number] | null) => {
          const volume = view.volumes[index]
          volume.chunkPlan = grid ? { gridDims: grid } : undefined
          // NiiVue clears the spread with the bricks.
          if (!grid) volume.chunkExplode = undefined
          return new Promise<void>((resolve) => {
            release.push(resolve)
          })
        },
      )
      parts.add_control({
        id: 'spread',
        kind: 'slider',
        x: 0,
        y: 0,
        bind: 'volume.0.spread',
      })
      const uploaded = async () => {
        for (const resolve of release) resolve()
        await Bun.sleep(0)
      }
      return {
        ...parts,
        set_volume: coreHandlers(hostOf(view)).set_volume,
        uploaded,
      }
    }
    const later = [
      [3, { enabled: true, scale: [3, 3, 3] }],
      [1, null],
    ] as const

    for (const [last, expected] of later)
      it(`a set_volume of ${last} after the slider's pending 2`, async () => {
        const { memory, view, set_volume, uploaded } = held()
        memory.simulate({ id: 'spread', type: 'input', value: 2 })
        await Bun.sleep(0)
        await set_volume({ volume: 0, spread: last })
        expect(view.volumes[0].chunkExplode).toEqual(expected)
        await uploaded()
        expect(view.volumes[0].chunkExplode).toEqual(expected)
      })

    for (const [last, expected] of later)
      it(`a slider of ${last} after set_volume's pending 2, which says it was superseded`, async () => {
        const { memory, view, set_volume, uploaded } = held()
        const call = set_volume({ volume: 0, spread: 2 })
        await Bun.sleep(0)
        memory.simulate({ id: 'spread', type: 'input', value: last })
        await Bun.sleep(0)
        expect(view.volumes[0].chunkExplode).toEqual(expected)
        await uploaded()
        const reply = await call
        expect(view.volumes[0].chunkExplode).toEqual(expected)
        expect(reply).toMatchObject({
          superseded: expect.stringContaining('later spread'),
        })
      })

    for (const [last, expected] of later)
      it(`a slider of ${last} while set_volume waits to untile and spread 1, which leaves the bricks`, async () => {
        const { memory, view, set_volume, uploaded } = held()
        const volume = view.volumes[0]
        volume.chunkPlan = { gridDims: [3, 3, 3] }
        volume.chunkExplode = { enabled: true, scale: [2, 2, 2] }
        let release = () => {}
        view.setVolume = mock(
          () =>
            new Promise<void>((resolve) => {
              release = resolve
            }),
        )
        const call = set_volume({
          volume: 0,
          opacity: 0.4,
          chunk_grid: null,
          spread: 1,
        })
        await Bun.sleep(0)
        memory.simulate({ id: 'spread', type: 'input', value: last })
        await Bun.sleep(0)
        expect(view.volumes[0].chunkExplode).toEqual(expected)
        release()
        await Bun.sleep(0)
        await uploaded()
        const reply = await call
        expect(view.volumes[0].chunkExplode).toEqual(expected)
        expect(volume.chunkPlan).toEqual({ gridDims: [3, 3, 3] })
        expect(view.setVolumeChunkGrid).not.toHaveBeenCalled()
        expect(reply).toMatchObject({
          superseded: expect.stringContaining('its bricks with it'),
        })
      })
  })

  it('names spread among the volume properties', () => {
    expect(() => resolveBinding('volume.0.spreads', settingsView())).toThrow(
      /spread\./,
    )
  })
})

/** The lighting levels of NiiVue's old tracts.atlas demo, as select options. */
const LIGHTING = [
  { id: 'matte', value: 0 },
  { id: 'low', value: 0.3 },
  { id: 'medium', value: 0.6 },
  { id: 'high', value: 1 },
]

describe('bindControls: selects that write values', () => {
  it('binds a number setting, writing the value of the option chosen', () => {
    const { add_control, memory, view } = setup()
    const got = add_control({
      id: 'light',
      kind: 'select',
      bind: 'volumeIllumination',
      options: LIGHTING,
      value: 'medium',
    }) as Reported
    expect(view.volumeIllumination).toBe(0.6)
    expect(got.control.value).toBe('medium')
    memory.simulate({ id: 'light', type: 'change', value: 'low' })
    expect(view.volumeIllumination).toBe(0.3)
  })

  it('starts at the option whose value the target holds', () => {
    const { add_control, view } = setup()
    view.volumeIllumination = 1
    const got = add_control({
      id: 'light',
      kind: 'segmented',
      bind: 'volumeIllumination',
      options: LIGHTING,
    }) as Reported
    expect(got.control.value).toBe('high')
  })

  it('shows the matching option after a change elsewhere, and none when no option matches', () => {
    const { add_control, controls, view } = setup()
    add_control({
      id: 'light',
      kind: 'select',
      bind: 'volumeIllumination',
      options: LIGHTING,
    })
    // A float32 round trip still matches.
    view.volumeIllumination = Math.fround(0.3)
    expect(controls.list()[0].value).toBe('low')
    view.volumeIllumination = 0.37
    expect(controls.list()[0].value).toBe('')
    expect(view.volumeIllumination).toBe(0.37)
  })

  it('writes the value through set_control', () => {
    const { add_control, set_control, view } = setup()
    add_control({
      id: 'light',
      kind: 'select',
      bind: 'volumeIllumination',
      options: LIGHTING,
    })
    const got = set_control({ id: 'light', value: 'high' }) as Reported
    expect(view.volumeIllumination).toBe(1)
    expect(got.control.value).toBe('high')
  })

  it('refuses a number bind unless every option carries a number, naming the option', () => {
    const { add_control, controls, view } = setup()
    expect(() =>
      add_control({
        id: 'light',
        kind: 'select',
        bind: 'volumeIllumination',
        options: [{ id: 'matte', value: 0 }, 'shiny'],
      }),
    ).toThrow(
      "volumeIllumination takes a number; give every option a value, e.g. {id: 'shiny', value: 0}",
    )
    expect(() =>
      add_control({
        id: 'light',
        kind: 'select',
        bind: 'volumeIllumination',
        options: [{ id: 'matte', value: 'zero' }],
      }),
    ).toThrow('"matte" has "zero"')
    expect(() =>
      add_control({ id: 'light', kind: 'select', bind: 'volumeIllumination' }),
    ).toThrow('options that each carry one')
    expect(controls.list()).toHaveLength(0)
    expect(view.volumeIllumination).toBe(0)
  })

  it('refuses an option whose value is out of the range the target takes', () => {
    const { add_control, controls, view } = setup()
    expect(() =>
      add_control({
        id: 'outline',
        kind: 'select',
        bind: 'volume.0.atlas_outline',
        options: [
          { id: 'Off', value: 0 },
          { id: 'Black', value: -1 },
        ],
        value: 'Off',
      }),
    ).toThrow(
      '"Black" writes -1, outside what volume.0.atlas_outline takes: 0 to 1.',
    )
    expect(controls.list()).toHaveLength(0)
    expect(loaded(view)[0].atlasOutline).toBeUndefined()
  })

  it('refuses a fraction for a whole-number target, and two options writing one value', () => {
    const { add_control, controls } = setup()
    expect(() =>
      add_control({
        id: 'pen',
        kind: 'select',
        bind: 'drawPenSize',
        options: [
          { id: 'thin', value: 1 },
          { id: 'half', value: 1.5 },
        ],
      }),
    ).toThrow('"half" writes 1.5, but drawPenSize takes whole numbers.')
    expect(() =>
      add_control({
        id: 'light',
        kind: 'select',
        bind: 'volumeIllumination',
        options: [
          { id: 'matte', value: 0 },
          { id: 'flat', value: 0 },
        ],
      }),
    ).toThrow('"matte" and "flat" both write 0')
    // Values a read-back cannot tell apart are twins too.
    expect(() =>
      add_control({
        id: 'light',
        kind: 'select',
        bind: 'volumeIllumination',
        options: [
          { id: 'third', value: 1 / 3 },
          { id: 'rounded', value: 0.3333333 },
        ],
      }),
    ).toThrow('"third" and "rounded" both write 0.3333333')
    expect(controls.list()).toHaveLength(0)
  })

  it('refuses new options without values on a select bound to a number', () => {
    const { add_control, set_control, controls } = setup()
    add_control({
      id: 'light',
      kind: 'select',
      bind: 'volumeIllumination',
      options: LIGHTING,
    })
    expect(() =>
      set_control({ id: 'light', options: ['dim', 'bright'] }),
    ).toThrow("{id: 'dim', value: 0}")
    expect(controls.list()[0].options).toEqual(
      LIGHTING.map((o) => ({ ...o, label: o.id })),
    )
  })

  it('binds a true-or-false setting through boolean values', () => {
    const { add_control, memory, view } = setup()
    add_control({
      id: 'cube',
      kind: 'segmented',
      bind: 'is3DCrosshairVisible',
      options: [
        { id: 'Shown', value: true },
        { id: 'Hidden', value: false },
      ],
    })
    memory.simulate({ id: 'cube', type: 'change', value: 'Hidden' })
    expect(view.is3DCrosshairVisible).toBe(false)
  })

  it('maps string values onto the choices a target takes', () => {
    const { add_control, view } = setup()
    add_control({
      id: 'drag',
      kind: 'select',
      bind: 'primaryDragMode',
      options: [
        { id: 'Window', value: 'contrast' },
        { id: 'Move', value: 'pan' },
      ],
      value: 'Move',
    })
    expect(view.primaryDragMode).toBe(3)
    expect(() =>
      add_control({
        id: 'drag2',
        kind: 'select',
        bind: 'primaryDragMode',
        options: [{ id: 'Paint', value: 'scribble' }],
      }),
    ).toThrow('scribble is not among them')
    expect(() =>
      add_control({
        id: 'drag3',
        kind: 'select',
        bind: 'primaryDragMode',
        options: [{ id: 'One', value: 1 }],
      }),
    ).toThrow('option "One" cannot write 1')
  })
})

describe('bindControls: both ways', () => {
  it('writes what the person does, and redraws', () => {
    const { add_control, memory, view } = setup()
    add_control({
      id: 'cube',
      kind: 'toggle',
      x: 0,
      y: 0,
      bind: 'is3DCrosshairVisible',
    })
    const drawn = (view.drawScene as ReturnType<typeof mock>).mock.calls.length
    memory.simulate({ id: 'cube', type: 'change', value: false })
    expect(view.is3DCrosshairVisible).toBe(false)
    expect(
      (view.drawScene as ReturnType<typeof mock>).mock.calls.length,
    ).toBeGreaterThan(drawn)
  })

  it('keeps a colour control without alpha from dropping the alpha it drives', () => {
    const { add_control, memory, view } = setup()
    add_control({ id: 'c', kind: 'color', x: 0, y: 0, bind: 'crosshairColor' })
    memory.simulate({ id: 'c', type: 'change', value: [0, 1, 0] })
    expect(Array.from(view.crosshairColor as number[])).toEqual([0, 1, 0, 0.5])
  })

  it('writes a slider while it moves but a text field only once committed', () => {
    const { add_control, memory, view } = setup()
    view.placeholderText = 'Drop a scan'
    add_control({ id: 'g', kind: 'slider', x: 0, y: 0, max: 4, bind: 'gamma' })
    memory.simulate({ id: 'g', type: 'input', value: 2 })
    expect(view.gamma).toBe(2)
    add_control({ id: 't', kind: 'text', x: 0, y: 0, bind: 'placeholderText' })
    memory.simulate({ id: 't', type: 'input', value: 'Dro' })
    expect(view.placeholderText).toBe('Drop a scan')
    memory.simulate({ id: 't', type: 'change', value: 'Drop here' })
    expect(view.placeholderText).toBe('Drop here')
  })

  it('shows a change made elsewhere on the control', () => {
    const { add_control, controls, view } = setup()
    add_control({ id: 'g', kind: 'slider', x: 0, y: 0, max: 4, bind: 'gamma' })
    // An agent's set_options, or anything else, changes the setting.
    const { set_options } = settingHandlers(hostOf(view))
    set_options({ options: { gamma: 3 } })
    const g = controls.list().find((c) => c.id === 'g')
    expect(g?.value).toBe(3)
  })

  it('reads the values before each frame of a surface that draws', () => {
    const { add_control, memory, view } = setup()
    add_control({
      id: 'o',
      kind: 'slider',
      x: 0,
      y: 0,
      bind: 'volume.1.opacity',
    })
    ;(view.volumes[1] as { opacity: number }).opacity = 0.25
    memory.frame()
    expect(memory.list()[0].value).toBe(0.25)
  })

  it('does not fight the person: what they set is not read back over itself', () => {
    const { add_control, memory } = setup()
    add_control({ id: 'g', kind: 'slider', x: 0, y: 0, max: 4, bind: 'gamma' })
    const update = mock(memory.update)
    memory.update = update
    memory.simulate({ id: 'g', type: 'change', value: 2 })
    memory.frame()
    expect(update).not.toHaveBeenCalled()
  })

  it("sets what it drives when the agent's set_control gives a value", () => {
    const { add_control, set_control, view } = setup()
    add_control({ id: 'g', kind: 'slider', x: 0, y: 0, max: 4, bind: 'gamma' })
    set_control({ id: 'g', value: 1.5 })
    expect(view.gamma).toBe(1.5)
  })

  it('rebinds and unbinds through set_control', () => {
    const { add_control, set_control, memory, view } = setup()
    add_control({
      id: 'o',
      kind: 'slider',
      x: 0,
      y: 0,
      bind: 'volume.0.opacity',
    })
    const moved = set_control({ id: 'o', bind: 'volume.1.opacity' }) as Reported
    expect(moved.control).toMatchObject({
      bind: 'volume.1.opacity',
      value: 0.5,
    })
    const loose = set_control({ id: 'o', bind: '' }) as Reported
    expect(loose.control.bind).toBeUndefined()
    memory.simulate({ id: 'o', type: 'change', value: 0.1 })
    expect(view.volumes[1].opacity).toBe(0.5)
  })

  it('leaves what a control drives alone when its cell is refused', () => {
    const { add_control, set_control, view } = setup()
    add_control({ id: 'a', kind: 'button', row: 0, col: 0 })
    add_control({ id: 's', kind: 'slider', row: 1, col: 0, bind: 'gamma' })
    expect(() =>
      add_control({
        id: 't',
        kind: 'slider',
        row: 0,
        col: 0,
        bind: 'gamma',
        value: 2,
      }),
    ).toThrow(/holds "a"/)
    expect(() => set_control({ id: 's', row: 0, value: 3 })).toThrow(
      /holds "a"/,
    )
    expect(view.gamma).toBe(1)
  })

  it('stops tracking a control once it is removed', () => {
    const { add_control, remove_control, controls, view } = setup()
    add_control({ id: 'g', kind: 'slider', x: 0, y: 0, max: 4, bind: 'gamma' })
    remove_control({ id: 'g' })
    view.gamma = 2
    expect(controls.list()).toHaveLength(0)
    // The same id comes back unbound, and what it was bound to is not read into it.
    const got = add_control({ id: 'g', kind: 'slider', x: 0, y: 0 }) as Reported
    expect(got.control.value).toBe(0)
  })
})

describe('bindControls: actions', () => {
  it('runs an action when a button is pressed, not while a value moves', () => {
    const run = mock(() => {})
    const { add_control, memory } = setup({
      reset: { description: 'Puts the view back.', run },
    })
    add_control({ id: 'r', kind: 'button', x: 0, y: 0, bind: 'action.reset' })
    memory.simulate({ id: 'r', type: 'press' })
    expect(run).toHaveBeenCalledWith({ id: 'r', type: 'press' })
    add_control({ id: 's', kind: 'slider', x: 0, y: 0, bind: 'action.reset' })
    memory.simulate({ id: 's', type: 'input', value: 0.5 })
    expect(run).toHaveBeenCalledTimes(1)
    memory.simulate({ id: 's', type: 'change', value: 0.5 })
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('reports an action that fails, by its control', async () => {
    const { add_control, memory, onError } = setup({
      boom: {
        description: 'Fails.',
        run: async () => {
          throw new Error('no')
        },
      },
    })
    add_control({ id: 'b', kind: 'button', x: 0, y: 0, bind: 'action.boom' })
    memory.simulate({ id: 'b', type: 'press' })
    await Promise.resolve()
    await Promise.resolve()
    expect(onError).toHaveBeenCalledTimes(1)
    expect(onError.mock.calls[0][0].message).toBe('no')
  })

  it('lists the forms and the actions in capabilities', () => {
    const { host } = setup({
      reset: { description: 'Puts the view back.', run: () => {} },
    })
    const caps = settingHandlers(host).capabilities({}) as {
      controlBindings: {
        forms: Array<{ form: string }>
        actions: Array<{ name: string; description: string }>
      }
    }
    expect(caps.controlBindings.forms.map((f) => f.form)).toContain(
      'volume.<index>.<property>',
    )
    expect(caps.controlBindings.actions).toEqual([
      { name: 'reset', description: 'Puts the view back.' },
    ])
  })
})

/** A view with a surface, a tract and a connectome. */
function meshView(writeWait?: number) {
  const meshes: ShownMesh[] = [
    {
      name: 'lh.pial',
      kind: 'mesh',
      opacity: 1,
      shaderType: 'phong',
      color: [1, 1, 1, 0.5],
      layers: [
        {
          name: 'curv',
          colormap: 'gray',
          calMin: 0,
          calMax: 2,
          globalMin: -1,
          globalMax: 4,
          opacity: 1,
          frame4D: 1,
          nFrame4D: 3,
        },
      ],
    },
    {
      name: 'yeh2022.trx',
      kind: 'tract',
      opacity: 1,
      tractOptions: {
        fiberRadius: 0.5,
        colorBy: 'fixed',
        fixedColor: [255, 0, 0, 128],
        visibleGroups: null,
      },
      trx: {
        groups: { CST: [], AF: [] },
        dps: { z_score: [] },
        dpsMeta: { z_score: { globalMin: 0, globalMax: 5 } },
      },
    },
    {
      name: 'net.jcon',
      kind: 'connectome',
      connectomeOptions: { nodeScale: 3 },
    },
  ]
  const options =
    (key: 'tractOptions' | 'connectomeOptions') =>
    (index: number, update: Record<string, unknown>) => {
      meshes[index][key] = { ...meshes[index][key], ...update }
      return Promise.resolve()
    }
  const view = baseView({
    meshes,
    meshShaders: ['phong', 'matte', 'flat'],
    colormaps: ['gray', 'warm'],
    setMesh: mock((index: number, update: MeshUpdate) => {
      Object.assign(meshes[index], update)
      return Promise.resolve()
    }),
    setTractOptions: mock(options('tractOptions')),
    setConnectomeOptions: mock(options('connectomeOptions')),
    setMeshLayerProperty: mock(
      (index: number, layer: number, update: MeshLayerUpdate) => {
        Object.assign(meshes[index].layers?.[layer] ?? {}, update)
        return Promise.resolve()
      },
    ),
    setMeshLayerFrame4D: mock((index: number, layer: number, frame: number) => {
      Object.assign(meshes[index].layers?.[layer] ?? {}, { frame4D: frame })
      return Promise.resolve()
    }),
  })
  const memory = memoryControls()
  const onError = mock((_error: Error) => {})
  const controls = bindControls(memory, { view, onError, writeWait })
  const host = hostOf(view)
  host.controls = controls
  const { add_control, set_control, list_controls } = controlHandlers(host)
  return {
    view,
    meshes,
    memory,
    onError,
    add_control,
    set_control,
    list_controls,
  }
}

describe('bindControls: meshes', () => {
  it("offers a tract's colour modes and scalars, direction standing for ''", () => {
    const { add_control, memory, meshes } = meshView()
    const got = add_control({
      id: 'c',
      kind: 'select',
      bind: 'mesh.1.tract.colorBy',
    }) as Reported
    expect(
      (got.control.options as Array<{ id: string }>).map((o) => o.id),
    ).toEqual(['direction', 'global', 'fixed', 'dps:z_score'])
    expect(got.control.value).toBe('fixed')
    memory.simulate({ id: 'c', type: 'change', value: 'direction' })
    expect(meshes[1].tractOptions?.colorBy).toBe('')
    memory.simulate({ id: 'c', type: 'change', value: 'dps:z_score' })
    expect(meshes[1].tractOptions?.colorBy).toBe('dps:z_score')
  })

  it('shows one group of a tract alone, or all of them, keeping its colouring', () => {
    const { add_control, memory, meshes, list_controls } = meshView()
    const got = add_control({
      id: 'g',
      kind: 'select',
      bind: 'mesh.1.tract.group',
    }) as Reported
    expect(
      (got.control.options as Array<{ id: string }>).map((o) => o.id),
    ).toEqual(['all', 'CST', 'AF'])
    expect(got.control.value).toBe('all')
    memory.simulate({ id: 'g', type: 'change', value: 'AF' })
    expect(meshes[1].tractOptions?.visibleGroups).toEqual(['AF'])
    expect(meshes[1].tractOptions?.colorBy).toBe('fixed')
    expect(meshes[1].tractOptions?.groupColors).toBeNull()
    memory.simulate({ id: 'g', type: 'change', value: 'all' })
    expect(meshes[1].tractOptions?.visibleGroups).toBeNull()
    // A change made elsewhere shows on the select.
    meshes[1].tractOptions = {
      ...meshes[1].tractOptions,
      visibleGroups: ['CST'],
    }
    const listed = list_controls({}) as {
      controls: Array<{ id: string; value: unknown }>
    }
    expect(listed.controls.find((c) => c.id === 'g')?.value).toBe('CST')
  })

  it('stops driving a mesh that another has replaced at its index', () => {
    const { add_control, memory, meshes, view, onError } = meshView()
    add_control({ id: 'g', kind: 'select', bind: 'mesh.1.tract.group' })
    meshes[1] = { name: 'net.jcon', kind: 'connectome' }
    memory.simulate({ id: 'g', type: 'change', value: 'AF' })
    expect(view.setTractOptions).not.toHaveBeenCalled()
    expect(onError.mock.calls[0][0].message).toContain('Bind it again')
  })

  it('keeps the last value of a mesh property once its mesh is replaced', () => {
    const { add_control, meshes, list_controls } = meshView()
    meshes[0].visible = false
    add_control({ id: 'v', kind: 'toggle', bind: 'mesh.0.visible' })
    meshes[0] = { ...meshes[0], visible: false }
    const listed = list_controls({}) as {
      controls: Array<{ id: string; value: unknown }>
    }
    expect(listed.controls.find((c) => c.id === 'v')?.value).toBe(false)
  })

  it('stops driving a mesh loaded again at its index from the same source', () => {
    const { add_control, memory, meshes, view, onError, list_controls } =
      meshView()
    add_control({ id: 'r', kind: 'slider', bind: 'mesh.1.tract.fiberRadius' })
    meshes[1] = {
      ...meshes[1],
      tractOptions: { ...meshes[1].tractOptions, fiberRadius: 2 },
    }
    // The new mesh's value does not show on the control bound to the old one.
    const listed = list_controls({}) as {
      controls: Array<{ id: string; value: unknown }>
    }
    expect(listed.controls.find((c) => c.id === 'r')?.value).toBe(0.5)
    memory.simulate({ id: 'r', type: 'change', value: 1 })
    expect(view.setTractOptions).not.toHaveBeenCalled()
    expect(onError.mock.calls[0][0].message).toContain('Bind it again')
  })

  it('hears a write that NiiVue fails later', async () => {
    const { add_control, memory, view, onError } = meshView()
    // The bind holds the setter it was made with, so it fails from the start.
    view.setTractOptions = mock(() => Promise.reject(new Error('boom')))
    add_control({ id: 'r', kind: 'slider', bind: 'mesh.1.tract.fiberRadius' })
    memory.simulate({ id: 'r', type: 'change', value: 1 })
    await Promise.resolve()
    expect(onError).toHaveBeenCalledTimes(1)
    expect(onError.mock.calls[0][0].message).toBe('boom')
  })

  it('reports a write NiiVue fails later as the error, with no control left', async () => {
    const { add_control, list_controls, view, onError } = meshView()
    view.setTractOptions = mock(() => Promise.reject(new Error('boom')))
    await expect(
      Promise.resolve(
        add_control({
          id: 'r',
          kind: 'slider',
          bind: 'mesh.1.tract.fiberRadius',
          value: 1,
        }),
      ),
    ).rejects.toThrow('boom')
    expect(list_controls({})).toEqual({ controls: [] })
    expect(onError).not.toHaveBeenCalled()
    // The failure frees the controls for the next call.
    add_control({ id: 'b', kind: 'button' })
  })

  it('reports a change NiiVue fails later as the error, the control as it was', async () => {
    const { add_control, set_control, list_controls, view } = meshView()
    view.setTractOptions = mock(() => Promise.reject(new Error('boom')))
    add_control({ id: 'r', kind: 'slider', bind: 'mesh.1.tract.fiberRadius' })
    await expect(
      Promise.resolve(set_control({ id: 'r', value: 1, label: 'Radius' })),
    ).rejects.toThrow('boom')
    const listed = list_controls({}) as {
      controls: Array<{ value: unknown; label?: string }>
    }
    expect(listed.controls[0]).toMatchObject({ value: 0.5 })
    expect(listed.controls[0].label).toBeUndefined()
  })

  it('shows what a failed change left on the target, not the change asked for', async () => {
    const { add_control, set_control, list_controls, view, meshes } = meshView()
    let fail = (_error: Error) => {}
    // As NiiVue does: the option is set, then the upload fails.
    view.setTractOptions = mock(
      (index: number, update: Record<string, unknown>) => {
        meshes[index].tractOptions = {
          ...meshes[index].tractOptions,
          ...update,
        }
        return new Promise<void>((_resolve, reject) => (fail = reject))
      },
    )
    add_control({ id: 'r', kind: 'slider', bind: 'mesh.1.tract.fiberRadius' })
    const made = Promise.resolve(
      set_control({ id: 'r', value: 1, label: 'Radius' }),
    )
    // A frame while NiiVue works leaves the control to the call.
    expect(list_controls({})).toMatchObject({ controls: [{ value: 0.5 }] })
    fail(new Error('boom'))
    await expect(made).rejects.toThrow('boom')
    const listed = list_controls({}) as {
      controls: Array<{ value: unknown; label?: string }>
    }
    expect(listed.controls[0]).toMatchObject({ value: 1 })
    expect(listed.controls[0].label).toBeUndefined()
  })

  it('shows what the person set during the wait, not the value it waited on', async () => {
    const { add_control, set_control, list_controls, view, memory, meshes } =
      meshView()
    let finish = () => {}
    const set = (index: number, update: Record<string, unknown>) => {
      meshes[index].tractOptions = { ...meshes[index].tractOptions, ...update }
    }
    view.setTractOptions = mock(
      (index: number, update: Record<string, unknown>) => {
        // A pending write of the agent's; the person's write goes straight through.
        set(index, update)
        if (update.fiberRadius !== 1) return Promise.resolve()
        return new Promise<void>((resolve) => (finish = resolve))
      },
    )
    add_control({ id: 'r', kind: 'slider', bind: 'mesh.1.tract.fiberRadius' })
    const made = Promise.resolve(set_control({ id: 'r', value: 1 }))
    memory.simulate({ id: 'r', type: 'change', value: 2 })
    finish()
    await made
    expect(list_controls({})).toMatchObject({ controls: [{ value: 2 }] })
  })

  it('gives up on a write that never finishes, and frees the controls', async () => {
    const { add_control, list_controls, view } = meshView(5)
    view.setTractOptions = mock(() => new Promise<void>(() => {}))
    await expect(
      Promise.resolve(
        add_control({
          id: 'r',
          kind: 'slider',
          bind: 'mesh.1.tract.fiberRadius',
          value: 1,
        }),
      ),
    ).rejects.toThrow('did not finish setting what "r" drives')
    add_control({ id: 'b', kind: 'button' })
    expect(list_controls({})).toMatchObject({ controls: [{ id: 'b' }] })
  })

  it("gives up inside the server's call timeout, so the agent hears why", async () => {
    expect(WRITE_WAIT_MS).toBeLessThan(CALL_TIMEOUT_MS)
    /** A bridge to a page that answers set_control from `handlers`. */
    const agent = (writeWait: number) => {
      const page = meshView(writeWait)
      page.view.setTractOptions = mock(() => new Promise<void>(() => {}))
      page.add_control({
        id: 'r',
        kind: 'slider',
        bind: 'mesh.1.tract.fiberRadius',
      })
      const bridge = new Bridge({ timeoutMs: 60 })
      const app: AppSocket = {
        send(text: string) {
          const request = JSON.parse(text) as {
            id?: number
            params?: Record<string, unknown>
          }
          if (request.id === undefined) return false
          const id = request.id
          Promise.resolve()
            .then(() => page.set_control(request.params ?? {}))
            .then(
              (result) => bridge.receive(app, JSON.stringify({ id, result })),
              (error: Error) =>
                bridge.receive(
                  app,
                  JSON.stringify({ id, error: error.message }),
                ),
            )
          return true
        },
      }
      bridge.attach(app)
      bridge.receive(
        app,
        JSON.stringify({
          hello: { id: 't', title: 't', url: 'http://x', state: {} },
        }),
      )
      return bridge.call('set_control', { id: 'r', value: 1 })
    }
    await expect(agent(20)).rejects.toThrow(
      'did not finish setting what "r" drives',
    )
    // A wait past the call timeout leaves the agent only the timeout.
    await expect(agent(200)).rejects.toThrow('did not answer')
  })

  it('holds other control changes off while a write is unfinished', async () => {
    const { add_control, set_control, list_controls, view, meshes } = meshView()
    let finish = () => {}
    const set = (index: number, update: Record<string, unknown>) => {
      meshes[index].tractOptions = { ...meshes[index].tractOptions, ...update }
    }
    view.setTractOptions = mock(
      (index: number, update: Record<string, unknown>) => {
        set(index, update)
        return new Promise<void>((resolve) => (finish = resolve))
      },
    )
    const made = add_control({
      id: 'r',
      kind: 'slider',
      bind: 'mesh.1.tract.fiberRadius',
      value: 1,
    })
    expect(() => add_control({ id: 'r', kind: 'button' })).toThrow(
      'still setting what "r" drives',
    )
    expect(() => set_control({ id: 'r', label: 'R' })).toThrow('still setting')
    finish()
    await made
    set_control({ id: 'r', label: 'R' })
    expect(list_controls({})).toMatchObject({
      controls: [{ id: 'r', label: 'R', value: 1 }],
    })
  })

  it('reports the control once NiiVue has set what it drives', async () => {
    const { add_control, list_controls, meshes } = meshView()
    const made = add_control({
      id: 'r',
      kind: 'slider',
      max: 2,
      bind: 'mesh.1.tract.fiberRadius',
      value: 1.5,
    })
    expect(made).toBeInstanceOf(Promise)
    expect(list_controls({})).toEqual({ controls: [] })
    const got = (await made) as Reported
    expect(got.control).toMatchObject({ id: 'r', value: 1.5 })
    expect(meshes[1].tractOptions?.fiberRadius).toBe(1.5)
  })

  it('reads no named groups as all of them shown', () => {
    const { add_control, meshes, list_controls } = meshView()
    add_control({ id: 'g', kind: 'select', bind: 'mesh.1.tract.group' })
    meshes[1].tractOptions = { ...meshes[1].tractOptions, visibleGroups: [] }
    const listed = list_controls({}) as {
      controls: Array<{ id: string; value: unknown }>
    }
    expect(listed.controls.find((c) => c.id === 'g')?.value).toBe('all')
  })

  it('declines a group select on a tract with no groups', () => {
    const { add_control, meshes } = meshView()
    meshes[1].trx = null
    expect(() =>
      add_control({ id: 'g', kind: 'select', bind: 'mesh.1.tract.group' }),
    ).toThrow('has no groups')
  })

  it('drives a tract option from a slider as it moves', () => {
    const { add_control, memory, view } = meshView()
    const got = add_control({
      id: 'r',
      kind: 'slider',
      x: 0,
      y: 0,
      max: 2,
      step: 0.1,
      bind: 'mesh.1.tract.fiberRadius',
    }) as Reported
    expect(got.control).toMatchObject({ value: 0.5, min: 0, max: 2 })
    memory.simulate({ id: 'r', type: 'input', value: 1.2 })
    expect(view.setTractOptions).toHaveBeenLastCalledWith(1, {
      fiberRadius: 1.2,
    })
  })

  it("takes a tract slider's range from NiiVue's examples when given none", () => {
    const { add_control } = meshView()
    const got = add_control({
      id: 'r',
      kind: 'slider',
      bind: 'mesh.1.tract.fiberRadius',
    }) as Reported
    expect(got.control).toMatchObject({ min: 0, max: 3, step: 0.1, value: 0.5 })
  })

  it('shows a mesh with visible unset as shown', () => {
    const { add_control, memory, meshes } = meshView()
    const got = add_control({
      id: 'v',
      kind: 'toggle',
      bind: 'mesh.0.visible',
    }) as Reported
    expect(got.control.value).toBe(true)
    memory.simulate({ id: 'v', type: 'change', value: false })
    expect(meshes[0].visible).toBe(false)
  })

  it('offers the mesh shaders and writes a mesh property', () => {
    const { add_control, memory, meshes } = meshView()
    const got = add_control({
      id: 's',
      kind: 'select',
      x: 0,
      y: 0,
      bind: 'mesh.0.shader',
    }) as Reported
    expect(got.control.value).toBe('phong')
    expect(
      (got.control.options as Array<{ id: string }>).map((o) => o.id),
    ).toEqual(['phong', 'matte', 'flat'])
    memory.simulate({ id: 's', type: 'change', value: 'matte' })
    expect(meshes[0].shaderType).toBe('matte')
  })

  it('holds a tract colour 0 to 1 and keeps the alpha it drives', () => {
    const { add_control, memory, meshes } = meshView()
    const got = add_control({
      id: 'c',
      kind: 'color',
      x: 0,
      y: 0,
      bind: 'mesh.1.tract.fixedColor',
    }) as Reported
    expect(got.control.value).toEqual([1, 0, 0])
    memory.simulate({ id: 'c', type: 'change', value: [0, 1, 0] })
    expect(meshes[1].tractOptions?.fixedColor).toEqual([0, 255, 0, 128])
  })

  it('shows a tract option changed elsewhere', () => {
    const { add_control, list_controls, meshes } = meshView()
    add_control({
      id: 'n',
      kind: 'number',
      x: 0,
      y: 0,
      bind: 'mesh.2.connectome.nodeScale',
    })
    meshes[2].connectomeOptions = { nodeScale: 5 }
    const { controls } = list_controls({}) as {
      controls: Array<{ value: unknown }>
    }
    expect(controls[0].value).toBe(5)
  })

  it("drives a mesh layer's threshold within the layer's range", () => {
    const { add_control, memory, meshes } = meshView()
    const got = add_control({
      id: 't',
      kind: 'slider',
      x: 0,
      y: 0,
      bind: 'mesh.0.layer.0.cal_min',
    }) as Reported
    expect(got.control.value).toBe(0)
    expect(got.control.min).toBe(-1)
    expect(got.control.max).toBe(4)
    memory.simulate({ id: 't', type: 'change', value: 1.5 })
    expect(meshes[0].layers?.[0].calMin).toBe(1.5)
  })

  it("drives a 4D mesh layer's frame, refusing one it does not have", () => {
    const { add_control, memory, meshes, onError } = meshView()
    const got = add_control({
      id: 'f',
      kind: 'slider',
      x: 0,
      y: 0,
      bind: 'mesh.0.layer.0.frame',
    }) as Reported
    expect(got.control).toMatchObject({ value: 1, min: 0, max: 2, step: 1 })
    memory.simulate({ id: 'f', type: 'change', value: 2 })
    expect(meshes[0].layers?.[0].frame4D).toBe(2)
    // A spec's own max may reach past the layer's frames.
    add_control({
      id: 'g',
      kind: 'number',
      x: 0,
      y: 1,
      max: 5,
      bind: 'mesh.0.layer.0.frame',
    })
    memory.simulate({ id: 'g', type: 'change', value: 3 })
    expect(onError.mock.calls[0]?.[0].message).toBe(
      'mesh.0.layer.0.frame takes a whole number, 0 to 2.',
    )
  })

  it("gives a mesh layer's negative window the layer's range", () => {
    const { add_control } = meshView()
    const got = add_control({
      id: 'n',
      kind: 'slider',
      x: 0,
      y: 0,
      bind: 'mesh.0.layer.0.cal_max_neg',
    }) as Reported
    expect(got.control).toMatchObject({ min: -1, max: 4 })
  })

  it('refuses a mesh layer window end that would cross the other end', () => {
    const { add_control, memory, view, onError } = meshView()
    add_control({
      id: 'hi',
      kind: 'slider',
      x: 0,
      y: 0,
      bind: 'mesh.0.layer.0.cal_max',
    })
    const before = memory.list().find((c) => c.id === 'hi')?.value
    memory.simulate({ id: 'hi', type: 'change', value: -0.5 })
    expect(view.setMeshLayerProperty).not.toHaveBeenCalled()
    // The refused value does not stay on the control.
    expect(memory.list().find((c) => c.id === 'hi')?.value).toBe(before)
    expect(onError.mock.calls[0]?.[0].message).toBe(
      'mesh.0.layer.0.cal_max cannot be -0.5: cal_min (0) must not be above cal_max (-0.5).',
    )
  })

  it("drives a mesh layer's colormap and opacity", () => {
    const { add_control, memory, meshes } = meshView()
    add_control({
      id: 'c',
      kind: 'select',
      x: 0,
      y: 0,
      bind: 'mesh.0.layer.0.colormap',
    })
    memory.simulate({ id: 'c', type: 'change', value: 'warm' })
    expect(meshes[0].layers?.[0].colormap).toBe('warm')
    add_control({
      id: 'o',
      kind: 'slider',
      x: 0,
      y: 1,
      bind: 'mesh.0.layer.0.opacity',
    })
    memory.simulate({ id: 'o', type: 'change', value: 0.25 })
    expect(meshes[0].layers?.[0].opacity).toBe(0.25)
  })

  it('stops driving a mesh layer loaded again in its place', () => {
    const { add_control, memory, meshes, view, onError } = meshView()
    add_control({
      id: 'o',
      kind: 'slider',
      x: 0,
      y: 0,
      bind: 'mesh.0.layer.0.opacity',
    })
    meshes[0].layers = [{ name: 'thickness', opacity: 1 }]
    memory.simulate({ id: 'o', type: 'change', value: 0.5 })
    expect(view.setMeshLayerProperty).not.toHaveBeenCalled()
    expect(onError.mock.calls[0]?.[0].message).toContain(
      'no longer the one this control was bound to',
    )
  })

  it('declines a layer a mesh does not have', () => {
    const { add_control } = meshView()
    const bind = (b: string) => () =>
      add_control({ id: 'x', kind: 'slider', x: 0, y: 0, bind: b })
    expect(bind('mesh.0.layer.3.opacity')).toThrow(
      'lh.pial has no layer 3: 1 is loaded.',
    )
    expect(bind('mesh.2.layer.0.opacity')).toThrow(
      'net.jcon has no layers; add_mesh_layer adds one.',
    )
    expect(bind('mesh.0.layer.0.width')).toThrow('not a mesh binding')
    expect(bind('mesh.0.layer.x.opacity')).toThrow('not a mesh binding')
  })

  it('holds a mesh colour 0 to 1 and keeps its alpha', () => {
    const { add_control, memory, meshes } = meshView()
    const got = add_control({
      id: 'k',
      kind: 'color',
      x: 0,
      y: 0,
      bind: 'mesh.0.color',
    }) as Reported
    expect(got.control.value).toEqual([1, 1, 1])
    memory.simulate({ id: 'k', type: 'change', value: [0, 1, 0] })
    expect(meshes[0].color).toEqual([0, 1, 0, 0.5])
  })

  it('declines a mesh it cannot reach, saying what a mesh bind may name', () => {
    const { add_control } = meshView()
    const bind = (b: string) => () =>
      add_control({ id: 'x', kind: 'slider', x: 0, y: 0, bind: b })
    expect(bind('mesh.4.opacity')).toThrow('There is no mesh 4: 3 are loaded.')
    expect(bind('mesh.0.tract.fiberRadius')).toThrow(
      'lh.pial is a mesh, not a tract.',
    )
    expect(bind('mesh.1.tract.groupColors')).toThrow('not a mesh binding')
    expect(bind('mesh.1.width')).toThrow('fiberRadius')
    expect(bind('mesh.1.opacity.x')).toThrow('not a mesh binding')
  })
})

describe('bindControls: dialogs', () => {
  it('opens a hidden dialog from a button bound to it', () => {
    const { add_control, memory } = setup()
    add_control({
      id: 'about',
      kind: 'dialog',
      label: 'About',
      x: 0,
      y: 0,
      open: false,
    })
    const open = () => memory.list().find((c) => c.id === 'about')?.open
    expect(open()).toBe(false)
    add_control({ id: 'b', kind: 'button', x: 0, y: 0, bind: 'dialog.about' })
    memory.simulate({ id: 'b', type: 'press' })
    expect(open()).toBe(true)
    memory.simulate({ id: 'about', type: 'press', item: 'ok' })
    expect(open()).toBe(false)
    memory.simulate({ id: 'b', type: 'press' })
    expect(open()).toBe(true)
  })

  it('declines a dialog that is not there, and reports one removed since', () => {
    const { add_control, remove_control, memory, onError } = setup()
    expect(() =>
      add_control({ id: 'b', kind: 'button', x: 0, y: 0, bind: 'dialog.nope' }),
    ).toThrow('There is no dialog "nope". Add it first, with open: false')
    add_control({ id: 't', kind: 'toggle', x: 0, y: 0 })
    expect(() =>
      add_control({ id: 'b', kind: 'button', x: 0, y: 0, bind: 'dialog.t' }),
    ).toThrow('"t" is a toggle, not a dialog.')
    add_control({ id: 'd', kind: 'dialog', x: 0, y: 0, open: false })
    add_control({ id: 'b', kind: 'button', x: 0, y: 0, bind: 'dialog.d' })
    remove_control({ id: 'd' })
    memory.simulate({ id: 'b', type: 'press' })
    expect(onError).toHaveBeenCalledTimes(1)
    expect(onError.mock.calls[0][0].message).toContain('no dialog "d"')
  })
})

describe('bindControls: data', () => {
  const palette = () => {
    const data = dataPalette([
      {
        id: 'mni',
        label: 'MNI152',
        tool: 'load_volume',
        args: { url: '/volumes/mni152.nii.gz' },
      },
    ])
    const load_volume = mock((_params: Record<string, unknown>) => ({}))
    data.connect({ load_volume })
    return { data, load_volume }
  }

  it('loads a palette entry from a button bound to it', async () => {
    const { data, load_volume } = palette()
    const view = settingsView()
    const memory = memoryControls()
    const controls = bindControls(memory, { view, data })
    const host = hostOf(view)
    host.controls = controls
    const { add_control } = controlHandlers(host)
    add_control({ id: 'b', kind: 'button', bind: 'data.mni' })
    memory.simulate({ id: 'b', type: 'press' })
    await Promise.resolve()
    expect(load_volume).toHaveBeenCalledWith({ url: '/volumes/mni152.nii.gz' })
    expect(controls.bindings?.().forms.map((f) => f.form)).toContain(
      'data.<id>',
    )
  })

  it('names the entries there when one is not, and declines without a palette', () => {
    const { data } = palette()
    const view = settingsView()
    const host = hostOf(view)
    host.controls = bindControls(memoryControls(), { view, data })
    const { add_control } = controlHandlers(host)
    expect(() =>
      add_control({ id: 'b', kind: 'button', bind: 'data.nope' }),
    ).toThrow('There is: mni')
    host.controls = bindControls(memoryControls(), { view })
    expect(() =>
      controlHandlers(host).add_control({
        id: 'b',
        kind: 'button',
        bind: 'data.mni',
      }),
    ).toThrow('no data palette')
    expect(() => resolveBinding('data.mni', view)).toThrow('only bindControls')
  })
})

describe('resolveBinding', () => {
  it('names the actions the page has when one is not there', () => {
    expect(() =>
      resolveBinding('action.go', settingsView(), {
        reset: { description: '', run: () => {} },
      }),
    ).toThrow('It has: reset')
  })

  it('declines a view part NiiVue lacks', () => {
    const view = baseView()
    expect(() => resolveBinding('view.slice', view)).toThrow('no sliceType')
  })
})
