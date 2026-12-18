import assert from 'node:assert/strict'
import test from 'node:test'
import { Context } from '@ejunz/cordis'
import { EaCoreKernel } from '../src/index.ts'
import type { LlmProvider } from '../src/contracts/llm.ts'
import type { SubagentProviderHandler } from '../src/kernel/subagent.ts'

const idleLlm: LlmProvider = {
  async *stream() {
    yield { type: 'done', stopReason: 'end_turn' as const }
  },
}

test('subagent provider registry emits lifecycle events for custom runs', async () => {
  const ctx = new Context()
  await ctx.plugin(EaCoreKernel, { llm: idleLlm })
  const events: string[] = []
  ctx.on('subagent/provider-added', (provider) => events.push(`added:${provider.name}`))
  ctx.on('subagent/provider-removed', (name) => events.push(`removed:${name}`))
  ctx.on('subagent/start', (info) => events.push(`start:${info.provider}`))
  ctx.on('subagent/end', (info) => events.push(`end:${info.provider}:${info.stopReason}`))

  const provider: SubagentProviderHandler = {
    name: 'custom',
    async start() {
      return {
        id: 'child-1',
        local: false,
        result: Promise.resolve({ id: 'child-1', local: false, stopReason: 'end_turn' }),
      }
    },
  }
  const dispose = ctx.subagents.register(provider)
  const outcome = await ctx.subagents.run({ provider: 'custom', input: 'hello' })
  assert.equal(outcome.id, 'child-1')
  assert.equal(outcome.provider, 'custom')
  assert.equal(outcome.runId.length > 0, true)
  dispose()
  assert.deepEqual(events, ['added:custom', 'start:custom', 'end:custom:end_turn', 'removed:custom'])
  await ctx.fiber.dispose()
})

test('the default in-process provider runs a child agent turn', async () => {
  const provider: LlmProvider = {
    async *stream() {
      yield { type: 'text', text: 'child reply' }
      yield { type: 'done', stopReason: 'end_turn' }
    },
  }
  const ctx = new Context()
  await ctx.plugin(EaCoreKernel, { llm: provider })
  const starts: string[] = []
  const ends: string[] = []
  ctx.on('subagent/start', (info) => starts.push(`${info.provider}:${info.local}`))
  ctx.on('subagent/end', (info) => ends.push(`${info.provider}:${info.stopReason}`))

  const outcome = await ctx.subagents.run({ input: 'hello', name: 'Child' })
  assert.equal(outcome.provider, 'in-process')
  assert.equal(outcome.local, true)
  assert.equal(outcome.stopReason, 'end_turn')
  assert.equal(outcome.lastAssistantMessage?.[0]?.type, 'text')
  assert.equal(outcome.lastAssistantMessage?.[0]?.type === 'text' ? outcome.lastAssistantMessage[0].text : '', 'child reply')
  assert.deepEqual(starts, ['in-process:true'])
  assert.deepEqual(ends, ['in-process:end_turn'])
  assert.equal(ctx.agents.list().length, 1)
  await ctx.fiber.dispose()
})
