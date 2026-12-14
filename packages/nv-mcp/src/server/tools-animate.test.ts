import { describe, expect, it } from 'bun:test'
import { connect, tab } from '../testing/fake-mcp'
import { Bridge } from './bridge'

async function lead(result: unknown): Promise<string> {
  const bridge = new Bridge()
  tab(bridge, 't1', 'one', () => result)
  const client = await connect(bridge)
  const reply = await client.callTool({
    name: 'animate',
    arguments: { azimuth: 10 },
  })
  const [first] = reply.content as Array<{ type: string; text?: string }>
  return first.text?.split('\n')[0] ?? ''
}

describe('animate lead', () => {
  it('names the parts NiiVue could not land', async () => {
    expect(
      await lead({
        completed: false,
        reason: 'failed',
        elapsedMs: 500,
        failed: ['azimuth', 'volumes[1]'],
      }),
    ).toBe(
      'NiiVue could not land azimuth, volumes[1]; the scene is short of the target there.',
    )
    expect(
      await lead({ completed: true, reason: 'finished', elapsedMs: 500 }),
    ).toBe('Finished the move in 500 ms.')
  })
})
