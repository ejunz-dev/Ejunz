import assert from 'node:assert/strict'
import test from 'node:test'
import { Context } from '@ejunz/cordis'
import { EaCoreKernel } from '../src/index.ts'
import type { LlmProvider } from '../src/contracts/llm.ts'
import type { SessionEvent, SessionStore } from '../src/contracts/session.ts'

const idleLlm: LlmProvider = {
  async *stream() {
    yield { type: 'done', stopReason: 'end_turn' as const }
  },
}

function userEvent(text: string): SessionEvent {
  return { type: 'user/message', at: new Date().toISOString(), content: [{ type: 'text', text }] }
}

test('session projections fold committed events and dispose by name', async () => {
  const ctx = new Context()
  await ctx.plugin(EaCoreKernel, { llm: idleLlm })
  const dispose = ctx.sessionProjections.register({
    name: 'user-count',
    initial: () => 0,
    apply: (count, event) => event.type === 'user/message' ? count + 1 : count,
  })
  const session = await ctx.sessions.create('projection-session')
  await session.append(userEvent('one'))
  await session.append({ type: 'step/start', at: new Date().toISOString(), turn: 1, step: 0 })
  await session.append(userEvent('two'))
  assert.equal(ctx.sessionProjections.snapshot<number>(session, 'user-count'), 2)
  assert.deepEqual(ctx.sessionProjections.snapshotAll(session), { 'user-count': 2 })
  assert.throws(
    () => ctx.sessionProjections.register({ name: 'user-count', initial: () => 0, apply: (state) => state }),
    /already registered/,
  )
  dispose()
  assert.deepEqual(ctx.sessionProjections.names(), [])
  await ctx.fiber.dispose()
})

test('session query lists live/stored sessions and pages history', async () => {
  const stored = new Map<string, SessionEvent[]>()
  let failAppend = false
  const store: SessionStore = {
    async load(id) {
      return [...(stored.get(id) ?? [])]
    },
    async append(id, event) {
      if (failAppend) throw new Error('append failed')
      const events = stored.get(id) ?? []
      events.push(event)
      stored.set(id, events)
    },
    async list() {
      return [...stored.keys()]
    },
    async flush() {},
  }
  const ctx = new Context()
  await ctx.plugin(EaCoreKernel, { llm: idleLlm, store })
  const alpha = await ctx.sessions.create('alpha')
  await alpha.append(userEvent('zero'))
  await alpha.append(userEvent('one'))
  await alpha.append(userEvent('two'))
  const beta = await ctx.sessions.create('beta')
  await beta.append(userEvent('beta'))

  assert.deepEqual((await ctx.sessions.storedIds()).sort(), ['alpha', 'beta'])
  const summaries = await ctx.sessionQuery.list()
  assert.deepEqual(summaries.map((summary) => [summary.id, summary.live, summary.eventCount]), [
    ['alpha', true, 3],
    ['beta', true, 1],
  ])
  const page = await ctx.sessionQuery.history('alpha', { offset: 1, limit: 1 })
  assert.equal(page.total, 3)
  assert.equal(page.events.length, 1)
  assert.equal(page.events[0]?.type, 'user/message')
  assert.equal(page.events[0]?.type === 'user/message' && page.events[0].content[0]?.type === 'text' ? page.events[0].content[0].text : '', 'one')

  failAppend = true
  const before = alpha.history.length
  await assert.rejects(alpha.append(userEvent('lost')), /append failed/)
  assert.equal(alpha.history.length, before)
  await ctx.fiber.dispose()
})

test('declarative agents are created during agent-loop initialization', async () => {
  const ctx = new Context()
  await ctx.plugin(EaCoreKernel, {
    llm: idleLlm,
    agents: [{
      id: 'configured',
      name: 'Configured',
      sessionId: 'configured-session',
      systemPrompt: 'extra prompt',
      model: 'configured-model',
    }],
  })
  const agent = ctx.agents.get('configured')
  assert.ok(agent)
  assert.equal(agent?.name, 'Configured')
  assert.equal(agent?.session.id, 'configured-session')
  assert.equal(agent?.systemPrompt, 'extra prompt')
  assert.equal(agent?.model, 'configured-model')
  await ctx.fiber.dispose()
})

test('a declarative startup failure emits agent-loop/config-start-failed', async () => {
  const store: SessionStore = {
    async load() { throw new Error('load failed') },
    async append() {},
    async list() { return [] },
  }
  const ctx = new Context()
  const failures: Array<{ sessionId: string; error: unknown }> = []
  ctx.on('agent-loop/config-start-failed', (payload) => failures.push(payload))
  await ctx.plugin(EaCoreKernel, {
    llm: idleLlm,
    store,
    agents: [{ id: 'broken', sessionId: 'bad-session' }],
  })
  assert.equal(failures.length, 1)
  assert.equal(failures[0]?.sessionId, 'bad-session')
  assert.match(String(failures[0]?.error instanceof Error ? failures[0].error.message : failures[0]?.error), /load failed/)
  assert.equal(ctx.agents.get('broken'), undefined)
  await ctx.fiber.dispose()
})

test('duplicate configured ids fail at load', async () => {
  const ctx = new Context()
  await assert.rejects(
    Promise.resolve().then(() => ctx.plugin(EaCoreKernel, {
      llm: idleLlm,
      agents: [{ id: 'dup' }, { id: 'dup' }],
    })),
    /duplicate configured agent id/,
  )
})
