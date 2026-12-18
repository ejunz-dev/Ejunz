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

test('runtime-context aggregates providers, suppresses unchanged snapshots, and stays out of the system prompt', async () => {
  const ctx = new Context()
  await ctx.plugin(EaCoreKernel, { llm: idleLlm, systemPrompt: 'base prompt' })
  let text = 'first context'
  ctx.systemPrompt.addContext({ name: 'test:context', order: 1, text: () => text })
  const agent = await ctx.agents.create()

  await collect(ctx.agentLoop.run(agent, 'one'))
  const first = agent.session.history.filter((event) => (
    event.type === 'user/message' && event.source?.kind === 'runtime-context'
  ))
  assert.equal(first.length, 1)
  const sections = first[0]?.type === 'user/message' && first[0].source?.kind === 'runtime-context'
    ? first[0].source.sections
    : undefined
  assert.deepEqual(sections?.map((section) => section.name), ['test:context', 'approval:policy'])
  const system = agent.session.history.find((event) => event.type === 'system/message')
  assert.equal(system?.type === 'system/message' ? system.text : '', 'base prompt')

  await collect(ctx.agentLoop.run(agent, 'two'))
  assert.equal(agent.session.history.filter((event) => (
    event.type === 'user/message' && event.source?.kind === 'runtime-context'
  )).length, 1)

  text = 'second context'
  await collect(ctx.agentLoop.run(agent, 'three'))
  const snapshots = agent.session.history.filter((event) => (
    event.type === 'user/message' && event.source?.kind === 'runtime-context'
  ))
  assert.equal(snapshots.length, 2)
  const last = snapshots.at(-1)
  const lastSections = last?.type === 'user/message' && last.source?.kind === 'runtime-context'
    ? last.source.sections
    : undefined
  assert.equal(lastSections?.find((section) => section.name === 'test:context')?.text, 'second context')
  await ctx.fiber.dispose()
})
