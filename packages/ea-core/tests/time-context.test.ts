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

async function collect<T>(iterable: AsyncIterable<T>): Promise<T[]> {
  const values: T[] = []
  for await (const value of iterable) values.push(value)
  return values
}

test('time-context appends its own durable source-attributed reading', async () => {
  const ctx = new Context()
  await ctx.plugin(EaCoreKernel, { llm: idleLlm, timeContext: { refreshIntervalMs: 0 } })
  const agent = await ctx.agents.create()
  await collect(ctx.agentLoop.run(agent, 'hello'))
  const readings = agent.session.history.filter((event) => (
    event.type === 'user/message'
    && event.source?.kind === 'time-context'
  ))
  assert.equal(readings.length, 1)
  const reading = readings[0]
  assert.equal(reading?.type === 'user/message' ? reading.source?.kind : '', 'time-context')
  assert.equal(reading?.type === 'user/message' && reading.source?.kind === 'time-context' ? reading.source.form : '', 'snapshot')
  assert.equal(reading?.type === 'user/message' && reading.source?.kind === 'time-context' ? reading.source.sections?.[0]?.name : '', 'time-context')
  const text = reading?.type === 'user/message' && reading.content[0]?.type === 'text' ? reading.content[0].text : ''
  assert.match(text, /Time sampled while preparing turn 1, step 0:/)
  assert.match(text, /Process time zone:/)
  await ctx.fiber.dispose()
})

test('time-context respects the refresh interval', async () => {
  const ctx = new Context()
  await ctx.plugin(EaCoreKernel, { llm: idleLlm, timeContext: { refreshIntervalMs: 600_000 } })
  const agent = await ctx.agents.create()
  await collect(ctx.agentLoop.run(agent, 'first'))
  await collect(ctx.agentLoop.run(agent, 'second'))
  const readings = agent.session.history.filter((event) => (
    event.type === 'user/message'
    && event.source?.kind === 'time-context'
  ))
  assert.equal(readings.length, 1)
  await ctx.fiber.dispose()
})
