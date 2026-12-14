/**
 * A tab and an agent without a browser, for the server tests: a socket on
 * the bridge that says hello and answers each call, and an MCP client
 * connected to a server over that bridge.
 */

import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'

import type { TabState } from '../protocol'
import type { AppSocket, Bridge } from '../server/bridge'
import type { Extension } from '../server/context'
import { buildServer } from '../server/tools'

/** Requests written to the socket go to `sent`; the welcome, to `welcomes`. */
export type Fake = AppSocket & { sent: string[]; welcomes: string[] }

/** Files the text where it belongs, and says whether it is a request to answer. */
export function sort(s: Fake, text: string): boolean {
  const message = JSON.parse(text) as { welcome?: { id: string } }
  if (message.welcome) {
    s.welcomes.push(message.welcome.id)
    return false
  }
  s.sent.push(text)
  return true
}

export const state = (extra: Partial<TabState> = {}): TabState => ({
  volume: 'mni152.nii.gz',
  crosshair: { mm: [0, 0, 0] },
  plane: { name: 'off', depth: 2, azimuth: 0, elevation: 0 },
  ...extra,
})

/** Connects a tab that says hello, and answers as `answer` says. */
export function tab(
  bridge: Bridge,
  id: string,
  title: string,
  answer: (
    method: string,
    params: Record<string, unknown>,
  ) => unknown = () => ({ ok: true }),
  tabState: TabState = state(),
  reconnect = false,
): Fake {
  const s: Fake = {
    sent: [],
    welcomes: [],
    send(text: string) {
      if (!sort(s, text)) return
      const request = JSON.parse(text) as {
        id: number
        method: string
        params: Record<string, unknown>
      }
      queueMicrotask(() =>
        bridge.receive(
          s,
          JSON.stringify({
            id: request.id,
            result: answer(request.method, request.params),
            state: tabState,
            tab: { title, url: 'http://x' },
          }),
        ),
      )
    },
  }
  bridge.attach(s)
  bridge.receive(
    s,
    JSON.stringify({
      hello: {
        id,
        title,
        url: 'http://x',
        state: tabState,
        ...(reconnect ? { reconnect } : {}),
      },
    }),
  )
  return s
}

/** An MCP client connected to a server with the core tools over `bridge`. */
export async function connect(
  bridge: Bridge,
  extensions: Extension[] = [],
  pageUrl?: string,
) {
  const server = buildServer({ bridge, extensions, pageUrl })
  const [clientEnd, serverEnd] = InMemoryTransport.createLinkedPair()
  await server.connect(serverEnd)
  const client = new Client({ name: 'test', version: '0' })
  await client.connect(clientEnd)
  return client
}
