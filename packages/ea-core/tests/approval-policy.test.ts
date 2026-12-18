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

test('approval policy changes are durable and inject an independent user-approval notice', async () => {
  const ctx = new Context()
  await ctx.plugin(EaCoreKernel, { llm: idleLlm })
  const agent = await ctx.agents.create()
  await ctx.approval.setPolicy(agent, 'never')
  assert.equal(ctx.approval.policyOf(agent), 'never')
  const policyEvent = agent.session.history.find((event) => event.type === 'approval/policy')
  assert.equal(policyEvent?.type === 'approval/policy' ? policyEvent.policy : '', 'never')

  await collect(ctx.agentLoop.run(agent, 'hello'))
  const notice = agent.session.history.find((event) => (
    event.type === 'user/message' && event.source?.kind === 'user-approval'
  ))
  assert.ok(notice)
  const text = notice?.type === 'user/message' && notice.content[0]?.type === 'text' ? notice.content[0].text : ''
  assert.match(text, /The user changed the approval policy/)
  await ctx.fiber.dispose()
})

test('approval policy never rejects asks before dispatching an answerer', async () => {
  let called = 0
  const ctx = new Context()
  await ctx.plugin(EaCoreKernel, {
    llm: idleLlm,
    approval: {
      async request() {
        called += 1
        return true
      },
    },
  })
  const agent = await ctx.agents.create()
  const request = {
    sessionId: agent.session.id,
    agentId: agent.id,
    callId: 'call-1',
    declaration: { name: 'probe', description: 'probe', parameters: { type: 'object', properties: {} } },
    args: {},
  }
  assert.equal(await ctx.approval.request(request), 'allowed-once')
  await ctx.approval.setPolicy(agent, 'never')
  assert.equal(await ctx.approval.request(request), 'rejected')
  assert.equal(called, 1)
  const decisions = agent.session.history
    .filter((event) => event.type === 'approval/decided')
    .map((event) => event.type === 'approval/decided' ? event.outcome : '')
  assert.deepEqual(decisions, ['allowed-once', 'rejected'])
  const asked = agent.session.history.filter((event) => event.type === 'approval/asked')
  assert.equal(asked.length, 2)
  await ctx.fiber.dispose()
})
