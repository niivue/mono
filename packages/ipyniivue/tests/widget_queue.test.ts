// Drives the generated widget's command queue with a fake NiiVue and model
// (issue #439: a running animateTo must not block stopAnimation).
import { expect, mock, test } from 'bun:test'

const log: string[] = []
let endAnimation = (_reason: string) => {}
let endLoad = () => {}
let endSettle = () => {}
let undoTop: number | undefined

const listeners: Record<string, (e: unknown) => void> = {}

class FakeNiiVue {
  registerVolumeTransform() {}
  addEventListener(name: string, h: (e: unknown) => void) {
    listeners[name] = h
  }
  removeEventListener() {}
  attachToCanvas() {
    return Promise.resolve()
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
  createElement: () => ({ style: {}, addEventListener() {} }),
}
g.requestAnimationFrame = (cb: () => void) => setTimeout(cb, 0)

const { default: widget } = await import(
  '../src/ipyniivue/static/_widget.template.js'
)

type Handler = () => void
function fakeModel() {
  const values: Record<string, unknown> = { _anywidget_id: crypto.randomUUID() }
  const handlers: Record<string, Handler[]> = {}
  const responses: { req_id: number; ok: boolean; result?: unknown }[] = []
  const events: [string, unknown][] = []
  const details: Record<string, unknown> = {}
  let seq = 0
  const model = {
    get: (k: string) => values[k],
    set: (k: string, v: unknown) => {
      values[k] = v
      const body = (v as { body?: { kind?: string } })?.body
      if (k === '_msg_outbox' && body?.kind === 'response')
        responses.push(body as (typeof responses)[number])
      if (k === '_msg_outbox' && body?.kind === 'event') {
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
    send: (cmd: string, args: unknown[] = []) => {
      seq++
      values._msg_inbox = [{ seq, body: { cmd, args, req_id: seq } }]
      for (const h of handlers['change:_msg_inbox'] ?? []) h()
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
