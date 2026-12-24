import { expect, it } from 'bun:test'
import NiiVue, {
  MULTIPLANAR_TYPE,
  SHOW_RENDER as NV_SHOW_RENDER,
  SLICE_TYPE,
} from '@niivue/niivue'

import { clipNormal } from './planes'
import { LAYOUTS, SHOW_RENDER, SLICE_TYPES } from './views'

// nv-mcp keeps its own copies of these so its browser and server code never
// import NiiVue at run time; this catches NiiVue changing under them.

const byName = (table: object) =>
  Object.fromEntries(
    Object.entries(table)
      .filter(([, n]) => typeof n === 'number')
      .map(([name, n]) => [name.toLowerCase(), n]),
  )

it('names the view numbers NiiVue uses', () => {
  expect(byName(SLICE_TYPE)).toEqual(SLICE_TYPES)
  expect(byName(MULTIPLANAR_TYPE)).toEqual(LAYOUTS)
  expect(byName(NV_SHOW_RENDER)).toEqual(SHOW_RENDER)
})

it('gives a clip plane the normal NiiVue gives it', () => {
  const nv = new NiiVue({ backend: 'webgl2' })
  nv.drawScene = () => {}
  nv.setClipPlane([0.2, 37, 12])
  const normal = clipNormal(37, 12)
  for (let i = 0; i < 3; i++)
    expect(nv.model.clipPlanes[i]).toBeCloseTo(normal[i], 6)
})
