import assert from 'node:assert/strict'
import test from 'node:test'
import { Context } from '@ejunz/cordis'
import { EaCoreKernel } from '../src/index.ts'
import type { LlmProvider } from '../src/contracts/llm.ts'

const idleLlm: LlmProvider = {
  async *stream() {
    yield { type: 'done', stopReason: 'end_turn' as const }
  },
}

test('registry registrations unwind when their contributing plugin disposes', async () => {
  const ctx = new Context()
  await ctx.plugin(EaCoreKernel, { llm: idleLlm })
  const fiber = ctx.plugin({
    name: 'test-registrations',
    inject: ['tools', 'commands', 'skills', 'subagents', 'sessionProjections'],
    apply(c: any) {
      c.tools.register(
        { name: 'probe', description: 'probe', parameters: { type: 'object', properties: {} } },
        async () => 'ok',
      )
      c.ToolSource({
        async catalog() {
          return [{ name: 'probe_source', description: 'probe source', parameters: { type: 'object', properties: {} } }]
        },
        async call() {
          return 'ok'
        },
      })
      c.commands.register({ name: 'probe-command' })
      c.skills.register({ name: 'probe-skill' })
      c.subagents.register({
        name: 'probe-provider',
        async start() {
          throw new Error('not used')
        },
      })
      c.sessionProjections.register({
        name: 'probe-projection',
        initial: () => 0,
        apply: (state: number) => state,
      })
    },
  })
  await fiber
  const context = { sessionId: 's', agentId: 'a', runtimeTools: [] }
  const signal = new AbortController().signal
  const before = (await ctx.tools.declarations(context, signal)).map((tool) => tool.name).sort()
  assert.deepEqual(before, ['probe', 'probe_source'])
  assert.equal(ctx.commands.get('probe-command')?.name, 'probe-command')
  assert.equal(ctx.skills.get('probe-skill')?.name, 'probe-skill')
  assert.equal(ctx.subagents.list().some((provider) => provider.name === 'probe-provider'), true)
  assert.equal(ctx.sessionProjections.names().includes('probe-projection'), true)

  await fiber.dispose()
  const after = (await ctx.tools.declarations(context, signal)).map((tool) => tool.name)
  assert.deepEqual(after, [])
  assert.equal(ctx.commands.get('probe-command'), undefined)
  assert.equal(ctx.skills.get('probe-skill'), undefined)
  assert.equal(ctx.subagents.list().some((provider) => provider.name === 'probe-provider'), false)
  assert.equal(ctx.sessionProjections.names().includes('probe-projection'), false)
  await ctx.fiber.dispose()
})
