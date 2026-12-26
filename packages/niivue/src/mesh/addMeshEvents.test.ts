import { expect, test } from 'bun:test'
import NiiVue from '@/index'
import type { NVMesh } from '@/NVTypes'
import { rejectionMessage, serveDevImages } from '@/testing/headless'

// addMesh emits meshLoaded for the mesh it added, rejects when a mesh cannot
// be read, and resolves without adding or emitting when superseded by a newer
// load. A removal made while a load is in flight must not hide the mesh that
// load adds. That the raced mesh also reaches the GPU is pinned by
// e2e/add-mesh-events.spec.ts.

// Over HTTP, so the missing mesh is a real 404.
const server = serveDevImages()
const MESH = server.url('/meshes/cortex_5124.mz3')

test('addMesh rejects on unreadable meshes and emits meshLoaded only for a mesh it added', async () => {
  const nv = new NiiVue({ backend: 'webgl2' })
  const loaded: NVMesh[] = []
  nv.addEventListener('meshLoaded', (e) => loaded.push(e.detail.mesh))

  // A mesh that cannot be read rejects, adds nothing and emits nothing.
  const notFound = await rejectionMessage(
    nv.addMesh({ url: server.url('/meshes/does-not-exist.mz3') }),
  )
  expect(notFound).toContain('404')
  const brokenGii = await rejectionMessage(
    nv.addMesh({
      url: new File(['<GIFTI><DataArray>junk'], 'broken.surf.gii'),
    }),
  )
  expect(brokenGii).toContain('readGII')
  expect({ events: loaded.length, meshes: nv.meshes.length }).toEqual({
    events: 0,
    meshes: 0,
  })

  // A removal while a load is in flight leaves the count where it started.
  await nv.addMesh({ url: MESH })
  loaded.length = 0
  const adding = nv.addMesh({ url: MESH })
  await nv.removeMesh(0)
  expect(await adding).toBe(nv.meshes[0])
  expect(nv.meshes).toHaveLength(1)
  expect(loaded).toHaveLength(1)
  expect(loaded[0]).toBe(nv.meshes[0])
})

test('addMesh distinguishes a failed read (rejects) from a superseded add (resolves without adding)', async () => {
  let release: () => void = () => {}
  const gate = new Promise<void>((r) => {
    release = r
  })
  const slow = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch() {
      await gate
      return new Response(
        await fetch(
          new URL(
            '../../../dev-images/images/meshes/cortex_5124.mz3',
            import.meta.url,
          ),
        ).then((r) => r.arrayBuffer()),
      )
    },
  })
  const nv = new NiiVue({ backend: 'webgl2' })
  const loaded: NVMesh[] = []
  nv.addEventListener('meshLoaded', (e) => loaded.push(e.detail.mesh))
  try {
    const adding = nv.addMesh({
      url: new URL('/slow.mz3', slow.url).href,
    })
    // A newer mesh load supersedes the in-flight addMesh.
    await nv.loadMeshes([])
    release()
    // Superseded add resolves cleanly without adding or emitting meshLoaded.
    expect(await adding).toBeNull()
    expect(nv.meshes).toHaveLength(0)
    expect(loaded).toHaveLength(0)
  } finally {
    slow.stop(true)
    nv.destroy()
  }
})

test('addMesh still rejects when an unreadable load fails after being superseded', async () => {
  let release: () => void = () => {}
  const gate = new Promise<void>((r) => {
    release = r
  })
  const slow = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch() {
      await gate
      return new Response('<GIFTI><DataArray>junk')
    },
  })
  const nv = new NiiVue({ backend: 'webgl2' })
  const loaded: NVMesh[] = []
  nv.addEventListener('meshLoaded', (e) => loaded.push(e.detail.mesh))
  try {
    const adding = nv.addMesh({
      url: new URL('/broken.surf.gii', slow.url).href,
    })
    await nv.loadMeshes([])
    release()
    expect(await rejectionMessage(adding)).toContain('readGII')
    expect(nv.meshes).toHaveLength(0)
    expect(loaded).toHaveLength(0)
  } finally {
    slow.stop(true)
    nv.destroy()
  }
})
