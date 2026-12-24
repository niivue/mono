/**
 * Test setup: map `window` to `globalThis` so the bridge's browser-flavoured
 * `resolveNativeSink` works under the Bun test runner. Loaded via
 * `bunfig.toml` [test] preload. Also the shared mock WKWebView host.
 */
import type { Envelope } from './bridge'

// biome-ignore lint/suspicious/noExplicitAny: global shim for tests
const w = globalThis as any
w.window = globalThis

export type MockHost = {
  messages: Envelope[]
  reply: (env: Envelope) => void
}

/** Capture what the bridge posts; `reply` drives envelopes back in. */
export function installMockHost(
  handlerName = 'niivue',
  jsGlobalName = '__niivueBridge',
): MockHost {
  const messages: Envelope[] = []
  w.webkit = {
    messageHandlers: {
      [handlerName]: { postMessage: (msg: Envelope) => messages.push(msg) },
    },
  }
  return {
    messages,
    // The Bridge constructor installed the live receiver at this global.
    reply: (env) => w[jsGlobalName].__receive(env),
  }
}

export function uninstallMockHost(jsGlobalName = '__niivueBridge') {
  delete w.webkit
  delete w[jsGlobalName]
}
