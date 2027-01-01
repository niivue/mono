// Drives the generated widget's command queue with a fake NiiVue and model
// (issue #439: a running animateTo must not block stopAnimation).
import { expect, mock, test } from 'bun:test'

const log: string[] = []
let endAnimation = (_reason: string) => {}
let endLoad = () => {}
let endSettle = () => {}
let undoTop: number | undefined
let attachFails = false
let rebuildFails = false

const listeners: Record<string, (e: unknown) => void> = {}

const viewers: FakeNiiVue[] = []
class FakeNiiVue {
  linkedTo?: unknown[]
  constructor() {
    viewers.push(this)
  }
  registerVolumeTransform() {}
  addEventListener(name: string, h: (e: unknown) => void) {
    listeners[name] = h
  }
  removeEventListener() {}
  attachToCanvas() {
    return attachFails ? Promise.reject(new Error('no GPU')) : Promise.resolve()
  }
  reinitializeView() {
    return new Promise((r) => setTimeout(() => r(!rebuildFails), 500))
  }
  animateTo() {
    log.push('animate:start')
    return new Promise<string>((resolve) => {
      endAnimation = resolve
    })
  }
  whenChunkStreamSettles() {
    log.push('settle:start')
    return new Promise<void>((resolve) => {
      endSettle = () => {
        log.push('settle:end')
        resolve()
      }
    })
  }
  stopAnimation() {
    log.push('stop')
    endAnimation('stopped')
  }
  loadVolumes() {
    log.push('load:start')
    return new Promise<void>((resolve) => {
      endLoad = () => {
        log.push('load:end')
        resolve()
      }
    })
  }
  meshes: object[] = []
  // The first mesh is too large for the GPU, as in NiiVue's _replaceMeshes.
  async loadMeshes(items: object[]) {
    this.meshes = items.map(() => ({}))
    for (const mesh of this.meshes) listeners.meshLoaded({ detail: { mesh } })
    this.meshes.shift()
    throw new Error('too large')
  }
  async loadImage(name: string) {
    if (name.endsWith('.obj')) this.meshes = []
    throw new Error('not found')
  }
  addColormap() {
    return 'Custom'
  }
  broadcastTo(targets: unknown[]) {
    this.linkedTo = targets
  }
  destroy() {}
  customData?: string
  setCustomData(value: string) {
    this.customData = value
  }
  serializeDocument() {
    return 'z'.repeat(6e6)
  }
  setOpacity() {
    log.push('setOpacity')
  }
  get annotationUndoTop() {
    return undoTop
  }
  annotationUndo() {
    undoTop = undefined
  }
}

mock.module('@niivue/niivue', () => ({ default: FakeNiiVue }))
mock.module('@niivue/nv-ext-image-processing', () => ({
  conform: {},
  connectedLabel: {},
  otsu: {},
  removeHaze: {},
}))
mock.module('@niivue/nv-ext-drawing', () => ({
  findDrawingBoundarySlices: () => null,
  interpolateMaskSlices: () => null,
}))

const g = globalThis as Record<string, unknown>
g.document = {
  createElement: () => ({
    style: {},
    addEventListener() {},
    appendChild(child: unknown) {
      Object.assign(this, { firstChild: child })
    },
    setAttribute() {},
    removeAttribute() {},
    getContext: () => ({ getExtension: () => ({ loseContext() {} }) }),
  }),
}
g.requestAnimationFrame = (cb: () => void) => setTimeout(cb, 0)

const { default: widget } = await import(
  '../src/ipyniivue/static/_widget.template.js'
)

type Handler = () => void
function fakeModel() {
  // Every viewer has the same _anywidget_id: it names the Python class.
  const values: Record<string, unknown> = {
    _anywidget_id: 'ipyniivue.widget.NiiVue',
    _viewer_id: crypto.randomUUID(),
  }
  const handlers: Record<string, Handler[]> = {}
  const responses: {
    req_id: number
    ok: boolean
    result?: unknown
    error?: string
  }[] = []
  const events: [string, unknown][] = []
  const details: Record<string, unknown> = {}
  let seq = 0
  const model = {
    get: (k: string) => values[k],
    set: (k: string, v: unknown) => {
      values[k] = v
      if (k === '_subscribed_events')
        for (const h of handlers[`change:${k}`] ?? []) h()
      if (k !== '_msg_outbox') return
      const body = (v as { body: { kind?: string } }[]).at(-1)?.body
      if (body?.kind === 'response')
        responses.push(body as (typeof responses)[number])
      if (body?.kind === 'event') {
        const { name, detail } = body as { name: string; detail: unknown }
        events.push([name, values.annotation_undo_top])
        details[name] = detail
      }
    },
    save_changes() {},
    on: (evt: string, h: Handler) => {
      handlers[evt] ??= []
      handlers[evt].push(h)
    },
    off() {},
    push: (...bodies: object[]) => {
      values._msg_inbox = bodies.map((body) => ({ seq: ++seq, body }))
      for (const h of handlers['change:_msg_inbox'] ?? []) h()
    },
    send: (cmd: string, args: unknown[] = [], awaited = true) => {
      model.push(awaited ? { cmd, args, req_id: seq + 1 } : { cmd, args })
      return seq
    },
  }
  return { model, responses, events, details }
}

const tick = () => new Promise((r) => setTimeout(r, 5))

async function mounted() {
  const fake = fakeModel()
  await widget.initialize({ model: fake.model })
  await widget.render({ model: fake.model, el: { appendChild() {} } })
  return fake
}

test('stopAnimation runs while animateTo is pending', async () => {
  log.length = 0
  const { model, responses } = await mounted()
  const animId = model.send('animateTo', [{ azimuth: 180 }])
  model.send('stopAnimation')
  await tick()
  expect(log).toEqual(['animate:start', 'stop'])
  expect(responses.find((r) => r.req_id === animId)).toMatchObject({
    ok: true,
    result: 'stopped',
  })
})

test('other commands still wait for the previous promise', async () => {
  log.length = 0
  const { model } = await mounted()
  model.send('loadVolumes', [[]])
  model.send('setOpacity', [0, 0.5])
  await tick()
  expect(log).toEqual(['load:start'])
  endLoad()
  await tick()
  expect(log).toEqual(['load:start', 'load:end', 'setOpacity'])
})

// Python's when_chunk_stream_settles() is fire-and-forget; the queue is its only barrier.
test('whenChunkStreamSettles holds the queue', async () => {
  log.length = 0
  const { model } = await mounted()
  model.send('whenChunkStreamSettles')
  model.send('setOpacity', [0, 0.5])
  await tick()
  expect(log).toEqual(['settle:start'])
  endSettle()
  await tick()
  expect(log).toEqual(['settle:start', 'settle:end', 'setOpacity'])
})

// A read-only property that becomes undefined (an emptied undo stack) syncs None.
test('read-only property cleared to undefined syncs null', async () => {
  undoTop = 7
  const { model } = await mounted()
  model.send('setOpacity', [0, 0.5])
  await tick()
  expect(model.get('annotation_undo_top')).toBe(7)
  model.send('annotationUndo')
  await tick()
  expect(model.get('annotation_undo_top')).toBeNull()
})

// Review of #834: a Python event handler reads read-only state the event changed.
test('an event syncs read-only properties before it reaches Python', async () => {
  undoTop = undefined
  const { events } = await mounted()
  undoTop = 3
  listeners.annotationChanged?.({ detail: { action: 'add', added: ['a'] } })
  expect(events).toContainEqual(['annotationChanged', 3])
})

// Review of #934: a DOM event in a detail keeps its prototype-getter fields.
test('a forwarded pointerEvent keeps its button and modifiers', async () => {
  const { details } = await mounted()
  class FakePointerEvent extends Event {
    get button() {
      return 2
    }
    get ctrlKey() {
      return true
    }
  }
  const pointerEvent = new FakePointerEvent('pointerup')
  listeners.slicePointerUp?.({ detail: { voxel: [1, 2, 3], pointerEvent } })
  expect(details.slicePointerUp).toMatchObject({
    voxel: [1, 2, 3],
    pointerEvent: { type: 'pointerup', button: 2, ctrlKey: true },
  })
})

// Links follow the target's life: it can appear after broadcast_to and close later.
test('broadcastTo links a viewer once it mounts and drops it when it closes', async () => {
  viewers.length = 0
  const { model } = await mounted()
  const late = fakeModel()
  model.send('broadcastTo', [[late.model.get('_viewer_id')]])
  await tick()
  expect(viewers[0].linkedTo).toEqual([])
  const close = await widget.initialize({ model: late.model })
  await widget.render({ model: late.model, el: { appendChild() {} } })
  expect(viewers[0].linkedTo).toEqual([viewers[1]])
  close()
  expect(viewers[0].linkedTo).toEqual([])
})

// Colab merges state updates while the kernel is busy: only the last one arrives.
test('messages wait in the outbox until Python acknowledges them', async () => {
  const { model } = await mounted()
  const waiting = () =>
    (model.get('_msg_outbox') as { body: { name?: string } }[]).map(
      (m) => m.body.name ?? 'response',
    )
  model.set('_msg_outbox_ack', 1e6) // drop what mounting sent
  listeners.locationChange?.({ detail: 1 })
  model.set('_msg_outbox_ack', 0)
  model.send('getOpacity')
  await tick()
  listeners.annotationChanged?.({ detail: 2 })
  listeners.locationChange?.({ detail: 3 })
  listeners.locationChange?.({ detail: 4 }) // replaces only the previous move
  expect(waiting()).toEqual([
    'locationChange',
    'response',
    'annotationChanged',
    'locationChange',
  ])
  model.set('_msg_outbox_ack', 2e6) // by another page showing this widget
  listeners.locationChange?.({ detail: 4 })
  expect(model.get('_msg_outbox')).toMatchObject([{ seq: 2e6 + 1 }])
})

// Review of #1105: Jupyter closes the connection on a message over 10 MiB, and
// the event would travel again with every later message.
test('an event too large to send is dropped, and later replies still go', async () => {
  const { model, responses, details } = await mounted()
  listeners.volumeLoaded?.({ detail: '\u00e9'.repeat(6e6) }) // 12 MB as UTF-8
  expect(details.volumeLoaded).toBeUndefined()
  const id = model.send('setOpacity', [0, 0.5])
  await tick()
  expect(responses).toContainEqual({
    kind: 'response',
    req_id: id,
    ok: true,
    result: null,
  })
})

// Review of #1109: the property itself travels too, shares the budget with
// pending replies until acknowledged, and long errors are cut.
test('an oversized property is not mirrored and a long error is cut', async () => {
  const { model, responses } = await mounted()
  viewers.at(-1)?.setCustomData('x'.repeat(11e6))
  listeners.change?.({ detail: { property: 'customData' } })
  expect(model.get('custom_data')).toBeUndefined()
  model.send('y'.repeat(6e5))
  await tick()
  expect(responses[0]).toMatchObject({ ok: false })
  expect(responses[0].error?.length).toBeLessThan(5000)

  // Unsubscribed mirrored property + reply in one merged save must stay under 10 MB.
  model.set('_subscribed_events', [])
  model.set('_msg_outbox_ack', 1e6)
  viewers.at(-1)?.setCustomData('x'.repeat(6e6))
  listeners.change?.({ detail: { property: 'customData' } })
  expect(model.get('custom_data')).toHaveLength(6e6)
  expect(model.get('_msg_outbox')).toMatchObject([{ body: { kind: 'sync' } }])
  const blockedId = model.send('serializeDocument')
  await tick()
  expect(responses.find((r) => r.req_id === blockedId)).toMatchObject({
    ok: false,
  })
  model.set('_msg_outbox_ack', 2e6)
  // A value Python already has takes none of the budget.
  listeners.change?.({ detail: { property: 'customData' } })
  const okId = model.send('serializeDocument')
  await tick()
  expect(responses.find((r) => r.req_id === okId)).toMatchObject({ ok: true })
})

// Review of #1105: the first attach was tried once, whatever happened to it.
test('a failed first attach is tried again on the next view', async () => {
  const realSetTimeout = globalThis.setTimeout
  try {
    const fake = fakeModel()
    await widget.initialize({ model: fake.model })
    const render = () =>
      widget.render({ model: fake.model, el: { appendChild() {} } })
    attachFails = true
    await expect(render()).rejects.toThrow('no GPU')
    g.setTimeout = (cb: () => void, ms = 0) => realSetTimeout(cb, ms / 1000)
    const failedId = fake.model.send('__ready__')
    g.setTimeout = realSetTimeout
    await new Promise((r) => realSetTimeout(r, 30))
    expect(fake.responses).toMatchObject([{ req_id: failedId, ok: false }])
    attachFails = false
    await render()
    const id = fake.model.send('__ready__')
    await tick()
    expect(fake.responses.at(-1)).toMatchObject({ req_id: id, ok: true })
  } finally {
    g.setTimeout = realSetTimeout
    attachFails = false
  }
})

// Review of #1105: a closed viewer gives up its GPU context after a second.
test('a closed viewer answers awaited calls, keeps the rest, and retries a failed rebuild', async () => {
  const realSetTimeout = globalThis.setTimeout
  const sleep = (ms: number) => new Promise((r) => realSetTimeout(r, ms))
  // 100 times faster than the widget asks for.
  g.setTimeout = (cb: () => void, ms = 0) => realSetTimeout(cb, ms / 100)
  try {
    log.length = 0
    const { model, responses } = fakeModel()
    await widget.initialize({ model })
    const el = { appendChild() {}, textContent: '' }
    const render = () => widget.render({ model, el })
    const close = await render()
    close()
    await sleep(30)

    // Python's set_opacity() is fire-and-forget: it waits for the next view.
    const headId = model.send('getOpacity')
    model.send('setOpacity', [0, 0.5], false)
    const closedId = model.send('getOpacity')
    await sleep(20)
    expect(responses).toEqual([]) // the next cell may be about to show it
    await sleep(80)
    expect(responses).toMatchObject([
      { req_id: headId, ok: false },
      { req_id: closedId, ok: false },
    ])
    expect(responses[0].error).toContain('closed')

    rebuildFails = true
    const second = { appendChild() {}, textContent: '' }
    await Promise.all([render(), widget.render({ model, el: second })])
    expect(el.textContent).toContain('could not')
    expect(second.textContent).toContain('could not')
    expect(log).toEqual([])

    rebuildFails = false
    const id = model.send('__ready__')
    await render()
    await sleep(100)
    expect(log).toEqual(['setOpacity'])
    // One reply each: the closed-viewer timer must not answer a second time.
    expect(responses).toMatchObject([
      { req_id: headId, ok: false },
      { req_id: closedId, ok: false },
      { req_id: id, ok: true },
    ])
  } finally {
    g.setTimeout = realSetTimeout
    rebuildFails = false
  }
})

const volumes = (i: number, extra = {}) => ({
  cmd: 'loadVolumes',
  args: [[{ url: `${i}.nii` }]],
  _role: 'load',
  _part: 'volumes',
  ...extra,
})
const opacity = {
  cmd: 'setOpacity',
  args: [0, 0.5],
  _role: 'display',
  _part: 'volumes',
}

// Stepping quickly through maps downloaded and drew every one.
test('a load still waiting is dropped for a newer one, unless order matters', async () => {
  const { model } = await mounted()
  const run = async (bodies: object[]) => {
    log.length = 0
    model.push(bodies[0])
    await tick()
    model.push(...bodies.slice(1))
    for (let i = 0; i < bodies.length; i++) {
      await tick()
      endLoad()
    }
    await tick()
    return log.filter((l) => l !== 'load:end').join(' ')
  }
  const steps = Array.from({ length: 9 }, (_, i) => [volumes(i), opacity])
  expect(await run(steps.flat())).toBe(
    'load:start setOpacity load:start setOpacity',
  )
  // An awaited command, or one that adds to the scene, needs the load before it.
  for (const between of [
    { cmd: 'stopAnimation', args: [] },
    { ...opacity, req_id: 1 },
  ])
    expect(
      (await run([volumes(0), volumes(1), between, volumes(2)])).match(/load/g),
    ).toHaveLength(3)
})

test('a failed mesh load names the meshes that stayed', async () => {
  const { model } = await mounted()
  model.push({ cmd: 'loadMeshes', args: [[{}, {}, {}]], _id: 7 })
  await tick()
  model.push({ cmd: 'loadImage', args: ['a.nii'], _id: 8 })
  model.push({ cmd: 'loadImage', args: ['a.obj'], _id: 9 })
  await tick()
  const sent = model.get('_msg_outbox') as { body: { kind: string } }[]
  const sync = { kind: 'sync', ok: false }
  expect(sent.map((m) => m.body).filter((b) => b.kind === 'sync')).toEqual([
    { ...sync, id: 7, kept: [1, 2] },
    { ...sync, id: 8, kept: undefined },
    { ...sync, id: 9, kept: [] },
  ] as never)
})

// A reloaded page found the commands already taken.
test('a new page waits for the scene and runs each command once', async () => {
  const fake = fakeModel()
  fake.model.set('_msg_inbox_ack', 5)
  await widget.initialize({ model: fake.model })
  await widget.render({ model: fake.model, el: { appendChild() {} } })
  const asked = fake.model.get('_msg_outbox') as { body: { page: string } }[]
  const { page } = asked[0].body
  log.length = 0
  const addColormap = { cmd: 'addColormap', args: ['custom', {}], _kept: 2 }
  const broken = { cmd: 'loadImage', args: ['a.nii'], _kept: 3 }
  const scene = {
    cmd: '__replay__',
    args: [{ ...opacity, _kept: 1 }, addColormap, broken],
  }
  fake.model.push(
    { ...opacity, _kept: 1 },
    { ...addColormap, req_id: 21 },
    { ...broken, req_id: 22 },
    { ...opacity, _kept: 4, req_id: 23 }, // no longer in the scene
    { cmd: 'stopAnimation' },
  )
  await tick()
  expect(log).toEqual([])
  fake.model.push({ ...scene, _page: 'another' })
  fake.model.push({ ...scene, _page: page })
  await tick()
  expect(log).toEqual(['setOpacity', 'stop'])
  expect(fake.responses).toMatchObject([
    { req_id: 21, ok: true, result: 'Custom' },
    { req_id: 22, ok: false },
    { req_id: 23, ok: true, result: null },
  ])
})
