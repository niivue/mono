import { afterEach, describe, expect, spyOn, test } from 'bun:test'
import NiiVue from '@/index'
import { log } from '@/logger'
import { MESH_MATERIAL_DEFAULTS, meshMaterial } from '@/mesh/meshMaterial'
import { devImageUrl, documentFile } from '@/testing/headless'

const MESH = devImageUrl('meshes/cortex_5124.mz3')
const TRACT = devImageUrl('meshes/colby.trx')
const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

let warn: ReturnType<typeof spyOn> | null = null
afterEach(() => warn?.mockRestore())

describe('meshMaterial', () => {
  test('an unset material is the classic phong look', () => {
    expect(MESH_MATERIAL_DEFAULTS).toEqual({
      ambient: 0.35,
      specular: 0.2,
      shininess: 10,
    })
    expect(meshMaterial({})).toEqual([0.35, 0.2, 10])
  })

  test('set values are used, and unusable ones fall back to the default', () => {
    expect(
      meshMaterial({ ambient: 0.1, specular: 0.8, shininess: 40 }),
    ).toEqual([0.1, 0.8, 40])
    expect(
      meshMaterial({ ambient: -1, specular: Number.NaN, shininess: 0 }),
    ).toEqual([0.35, 0.2, 10])
  })
})

describe('setMesh material', () => {
  test('ambient, specular and shininess are draw-time: no re-upload', async () => {
    const nv = new NiiVue({ backend: 'webgl2' })
    await nv.loadMeshes([{ url: MESH }])
    const version = nv.meshes[0]._dataVersion ?? 0
    await nv.setMesh(0, { ambient: 0.1, specular: 0.8, shininess: 40 })
    expect(nv.meshes[0]).toMatchObject({
      ambient: 0.1,
      specular: 0.8,
      shininess: 40,
    })
    expect(nv.meshes[0]._dataVersion ?? 0).toBe(version)
  })

  test('a negative or non-finite value warns and changes nothing', async () => {
    const nv = new NiiVue({ backend: 'webgl2' })
    await nv.loadMeshes([{ url: MESH }])
    warn = spyOn(log, 'warn').mockImplementation(() => {})
    await nv.setMesh(0, { specular: -0.5, opacity: 0.5 })
    await nv.setMesh(0, { shininess: Number.POSITIVE_INFINITY })
    expect(warn).toHaveBeenCalledTimes(2)
    expect(nv.meshes[0].specular).toBeUndefined()
    expect(nv.meshes[0].shininess).toBeUndefined()
    expect(nv.meshes[0].opacity).toBe(1)
  })

  test('a tract keeps the material it was loaded with', async () => {
    const nv = new NiiVue({ backend: 'webgl2' })
    await nv.loadMeshes([{ url: TRACT, specular: 0.6, shininess: 30 }])
    expect(meshMaterial(nv.meshes[0])).toEqual([0.35, 0.6, 30])
  })

  test('a document keeps a set material and stays unchanged without one', async () => {
    const nv = new NiiVue({ backend: 'webgl2' })
    await nv.loadMeshes([{ url: MESH }])
    const plain = decode(
      nv.serializeDocument({ format: 'json', linkData: true }),
    )
    await nv.setMesh(0, { ambient: 0.2, specular: 0.7, shininess: 25 })
    const embedded = nv.serializeDocument()
    const linked = nv.serializeDocument({ format: 'json', linkData: true })

    const nvA = new NiiVue({ backend: 'webgl2' })
    await nvA.loadDocument(documentFile(embedded, 'shiny.nvd'))
    const nvB = new NiiVue({ backend: 'webgl2' })
    await nvB.loadDocument(documentFile(linked, 'shiny.json'))

    expect(plain).not.toContain('specular')
    expect(meshMaterial(nvA.meshes[0])).toEqual([0.2, 0.7, 25])
    expect(meshMaterial(nvB.meshes[0])).toEqual([0.2, 0.7, 25])
  })
})
