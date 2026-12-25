import { expect } from '@playwright/test'
import { webgpuUse } from './launchOptions'
import { test } from './sharedPage'

test.use(webgpuUse)

// addMesh emits meshLoaded for the mesh it added, rejects when a mesh cannot
// be read, and adds nothing; a removal made while a load is in flight must not
// hide the mesh that load adds.

const MESH_A = '/meshes/scalp.mz3'
const MESH_B = '/meshes/cortex_5124.mz3'

test('addMesh emits meshLoaded only for a mesh it added', async ({ page }) => {
  test.setTimeout(120_000)

  const result = await page.evaluate(`(async () => {
    const { default: NiiVue } = await import('/src/index.ts')
    const canvas = document.createElement('canvas')
    canvas.width = 128
    canvas.height = 128
    document.body.appendChild(canvas)
    const nv = new NiiVue({ backend: 'webgl2' })
    await nv.attachToCanvas(canvas)
    const loaded = []
    nv.addEventListener('meshLoaded', (e) => loaded.push(e.detail.mesh))

    // A mesh that cannot be read rejects, adds nothing and emits nothing.
    let rejected = false
    try {
      await nv.addMesh({ url: '/meshes/does-not-exist.mz3' })
    } catch {
      rejected = true
    }
    const afterFailure = {
      rejected,
      events: loaded.length,
      meshes: nv.meshes.length,
    }

    // A removal while a load is in flight leaves the count where it started.
    await nv.addMesh({ url: '${MESH_B}' })
    loaded.length = 0
    const adding = nv.addMesh({ url: '${MESH_A}' })
    await nv.removeMesh(0)
    await adding
    const added = nv.meshes[0]
    const raced = {
      events: loaded.length,
      isAdded: loaded[0] === added,
      meshes: nv.meshes.length,
      uploaded: !!nv.view._getMeshGpu(added),
    }
    nv.destroy()
    return { afterFailure, raced }
  })()`)

  expect(result).toEqual({
    afterFailure: { rejected: true, events: 0, meshes: 0 },
    raced: { events: 1, isAdded: true, meshes: 1, uploaded: true },
  })
})

for (const backend of ['webgl2', 'webgpu'] as const)
  test(`a mesh the GPU refuses is reported and not retried (${backend})`, async ({
    page,
  }) => {
    const result = await page.evaluate(`(async () => {
      const { default: NiiVue } = await import('/src/index.ts')
      const canvas = document.createElement('canvas')
      document.body.appendChild(canvas)
      const nv = new NiiVue({ backend: '${backend}' })
      await nv.attachToCanvas(canvas)
      const why = (p) => p.then(() => 'ok', (e) => e.name)
      const mesh = { url: '${MESH_B}' }
      await nv.addMesh(mesh)
      const held = nv.meshes[0]

      // Refuse as a driver does: an empty buffer, or a size limit.
      const view = nv.view
      const target = view.gl ?? view.device
      const key = view.gl ? 'bufferData' : 'limits'
      const refuse = () =>
        Object.defineProperty(target, key, {
          configurable: true,
          value: view.gl ? () => {} : { maxBufferSize: 1000 },
        })
      let uploads = 0
      const upload = view._uploadMeshGpu
      view._uploadMeshGpu = function (...args) {
        uploads++
        return upload.apply(this, args)
      }
      refuse()
      const add = await why(nv.addMesh(mesh))
      const edit = await why(nv.setMesh(0, { color: [1, 0, 0, 1] }))
      const rebuild = await why(nv.updateGLVolume())
      let errors = []
      nv.addEventListener('documentLoaded', (e) => { errors = e.detail.errors })
      const meshes = [mesh, mesh]
      await nv.loadDocument(
        new File([JSON.stringify({ version: 8, meshes })], 'scene.json'),
      )
      const inDocument = errors.map((e) => [e.kind, e.index, e.error.name])
      const left = nv.meshes.length

      delete target[key]
      const retried = await why(nv.addMesh(held))
      refuse()
      await why(nv.setMesh(0, { color: [1, 0, 0, 1] }))
      delete target[key]
      uploads = 0
      await nv.addMesh({ url: '${MESH_A}' })
      const uploadsForOther = uploads
      const again = await why(nv.setMesh(0, { color: [0, 1, 0, 1] }))
      const drawn = !!view._getMeshGpu(nv.meshes[0])
      nv.destroy()
      return { backend: nv.backend, retried, add, edit, rebuild, inDocument, left, uploadsForOther, again, drawn }
    })()`)
    expect(result).toEqual({
      backend,
      retried: 'ok',
      add: 'RangeError',
      edit: 'RangeError',
      rebuild: 'RangeError',
      inDocument: [
        ['mesh', 0, 'RangeError'],
        ['mesh', 1, 'RangeError'],
      ],
      left: 0,
      uploadsForOther: 1,
      again: 'ok',
      drawn: true,
    })
  })
