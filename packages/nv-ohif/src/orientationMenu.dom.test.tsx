import { afterAll, beforeAll, expect, test } from 'bun:test'
import type NiiVue from '@niivue/niivue'
import { SLICE_TYPE, VOLUME_RENDER_MODE } from '@niivue/niivue'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { OrientationMenu } from './orientationMenu'

// A DOM only for this file; the rest of the suite runs without one.
const win = new Window()
const saved = { window: globalThis.window, document: globalThis.document }
beforeAll(() => {
  Object.assign(globalThis, {
    window: win,
    document: win.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  })
})
afterAll(() => {
  Object.assign(globalThis, saved)
  win.close()
})

function mount() {
  const events = new EventTarget()
  const colormaps = new Set<string>()
  const nv = {
    volumes: [
      {
        hdr: { scl_slope: 1, scl_inter: 0 },
        robustMin: 0,
        robustMax: 100,
        globalMin: 0,
        colormap: 'gray',
        calMin: -160,
        calMax: 240,
      },
    ],
    sliceType: SLICE_TYPE.RENDER as number,
    volumeRenderMode: VOLUME_RENDER_MODE.CINEMATIC as number,
    volumeCinematic: { colormap: '', labelMode: 'none' },
    drawingVolume: null,
    hasColormap: (name: string) => colormaps.has(name),
    addColormap: (name: string) => {
      colormaps.add(name)
      return name
    },
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
  }
  const pane = win.document.createElement('div')
  win.document.body.appendChild(pane)
  const root = createRoot(pane as unknown as HTMLElement)
  const render = (base: string) =>
    act(() =>
      root.render(
        <OrientationMenu
          key={base}
          nv={nv as unknown as NiiVue}
          modality="CT"
        />,
      ),
    )
  const buttons = () => [...pane.getElementsByTagName('button')]
  const open = async () => {
    await act(async () => {
      pane.dispatchEvent(new win.Event('pointerenter'))
    })
    await act(async () => buttons()[0]?.click())
  }
  const pick = async (label: string) => {
    await open()
    await act(async () =>
      buttons()
        .find((b) => b.textContent === label)
        ?.click(),
    )
  }
  const labels = async () => {
    await open()
    const shown = buttons().map((b) => b.textContent)
    await act(async () => buttons()[0]?.click())
    return shown
  }
  // A base load clears the look (NiivueViewport), then announces the volume.
  const load = async (base: string) => {
    nv.volumeCinematic = { colormap: '', labelMode: 'none' }
    await render(base)
    await act(async () => {
      events.dispatchEvent(new Event('volumeLoaded'))
    })
  }
  return {
    nv,
    render,
    load,
    pick,
    labels,
    unmount: () => act(() => root.unmount()),
  }
}

test('cinematic looks: menu order, re-pick clears, a new base series resets', async () => {
  const { nv, render, load, pick, labels, unmount } = mount()
  await render('series-a')
  // Views, then the looks (default first), then the CT presets.
  const shown = await labels()
  expect(shown.slice(1, 9)).toEqual([
    'Axial',
    'Sagittal',
    'Coronal',
    'Multiplanar',
    '3D',
    '3D Cinematic',
    'Skin + bone',
    'Bone',
  ])
  expect(shown[9]).toStartWith('CT-')
  expect(nv.volumeCinematic.colormap).toBe('niivue_cine_skin_bone')
  await pick('Bone')
  expect(nv.volumeCinematic.colormap).toBe('niivue_cine_bone')
  // Picking the shown look again returns to the default.
  await pick('Bone')
  expect(nv.volumeCinematic.colormap).toBe('niivue_cine_skin_bone')
  await pick('Bone')
  // NiivueViewport keys the menu on the base series, so a new one is at the default.
  await load('series-b')
  expect(nv.volumeCinematic.colormap).toBe('niivue_cine_skin_bone')
  await unmount()
})
