/**
 * Shared synchronous DOM/pointer stubs for interaction unit tests.
 */

export function withMockWindow<T>(
  fn: () => T,
  extra?: Record<string, unknown>,
): T {
  const savedWindow = globalThis.window
  globalThis.window = {
    addEventListener() {},
    removeEventListener() {},
    devicePixelRatio: 1,
    ...extra,
  } as never
  try {
    return fn()
  } finally {
    globalThis.window = savedWindow
  }
}

export function makePointerCanvas(
  width = 100,
  height = width,
  dpr = 1,
): HTMLCanvasElement {
  return {
    width: width * dpr,
    height: height * dpr,
    style: {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width, height }),
    addEventListener() {},
    removeEventListener() {},
    setPointerCapture() {},
    releasePointerCapture() {},
  } as unknown as HTMLCanvasElement
}

export function makePointerEvent(
  overrides: Partial<PointerEvent> = {},
): PointerEvent {
  return {
    button: 0,
    buttons: 1,
    pointerType: 'mouse',
    pointerId: 1,
    detail: 1,
    clientX: 50,
    clientY: 50,
    shiftKey: false,
    preventDefault() {},
    ...overrides,
  } as PointerEvent
}
