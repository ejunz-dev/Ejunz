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

test('settings advance document revisions and only report resolved changes', async () => {
  const ctx = new Context()
  await ctx.plugin(EaCoreKernel, { llm: idleLlm })
  const documents: Array<[string, number]> = []
  const updates: Array<[string, unknown, unknown, string]> = []
  ctx.on('settings/document-updated', (ns, revision) => documents.push([ns, revision]))
  ctx.on('settings/updated', (ns, next, prev, source) => updates.push([ns, next, prev, source]))

  await ctx.settings.set('agent', { model: 'a' })
  await ctx.settings.set('agent', { model: 'a' })
  await ctx.settings.set('agent', { model: 'b' }, 'provider')
  await ctx.settings.remove('agent')

  assert.deepEqual(documents, [['agent', 1], ['agent', 2], ['agent', 3], ['agent', 4]])
  assert.deepEqual(updates, [
    ['agent', { model: 'a' }, undefined, 'update'],
    ['agent', { model: 'b' }, { model: 'a' }, 'provider'],
    ['agent', undefined, { model: 'b' }, 'update'],
  ])
  assert.equal(await ctx.settings.get('agent'), undefined)
  await ctx.fiber.dispose()
})

test('credentials emit committed changes only', async () => {
  const ctx = new Context()
  await ctx.plugin(EaCoreKernel, { llm: idleLlm })
  const refs: string[] = []
  ctx.on('credentials/updated', (ref) => refs.push(ref))
  await ctx.credentials.set('DEEPSEEK_API_KEY', 'secret')
  await ctx.credentials.set('DEEPSEEK_API_KEY', 'secret')
  assert.equal(await ctx.credentials.get('DEEPSEEK_API_KEY'), 'secret')
  assert.equal(await ctx.credentials.unset('DEEPSEEK_API_KEY'), true)
  assert.equal(await ctx.credentials.unset('DEEPSEEK_API_KEY'), false)
  assert.deepEqual(refs, ['DEEPSEEK_API_KEY', 'DEEPSEEK_API_KEY'])
  await ctx.fiber.dispose()
})

test('commands and skills registries emit change notifications and dispose', async () => {
  const ctx = new Context()
  await ctx.plugin(EaCoreKernel, { llm: idleLlm })
  let commandChanges = 0
  let skillChanges = 0
  ctx.on('commands/change', () => {
    commandChanges += 1
  })
  ctx.on('skills/change', () => {
    skillChanges += 1
  })

  const disposeCommand = ctx.commands.register({ name: 'compact', description: 'Compact context' })
  assert.throws(() => ctx.commands.register({ name: 'compact' }), /already registered/)
  assert.equal(ctx.commands.get('compact')?.description, 'Compact context')
  disposeCommand()
  assert.equal(ctx.commands.get('compact'), undefined)

  const disposeSkill = ctx.skills.register({ name: 'review', description: 'Code review' })
  assert.throws(() => ctx.skills.register({ name: 'review' }), /already registered/)
  assert.equal(ctx.skills.list().length, 1)
  disposeSkill()
  assert.equal(ctx.skills.list().length, 0)

  assert.equal(commandChanges, 2)
  assert.equal(skillChanges, 2)
  await ctx.fiber.dispose()
})

test('goal operations emit scoped goal/changed events', async () => {
  const ctx = new Context()
  await ctx.plugin(EaCoreKernel, { llm: idleLlm })
  const agent = await ctx.agents.create()
  const changes: string[] = []
  agent.ctx.on('goal/changed', ({ change }) => changes.push(change.operation))

  const created = await ctx.goals.create(agent, { objective: 'finish refactor', maxGoalRounds: 3 })
  assert.equal(created.phase, 'active')
  assert.equal(ctx.goals.get(agent.session.id)?.objective, 'finish refactor')
  await assert.rejects(ctx.goals.create(agent, { objective: 'second' }), /already exists/)

  await ctx.goals.edit(agent, { objective: 'finish refactor v2' })
  await ctx.goals.pause(agent)
  await ctx.goals.resume(agent)
  await ctx.goals.block(agent, 'dependency', 'waiting on dependency')
  await ctx.goals.complete(agent)
  assert.equal(await ctx.goals.clear(agent), true)
  assert.equal(ctx.goals.get(agent.session.id), undefined)
  assert.deepEqual(changes, ['create', 'edit', 'pause', 'resume', 'block', 'complete', 'clear'])
  await ctx.fiber.dispose()
})


test('goal state restores from the durable session log', async () => {
  const stored = new Map<string, SessionEvent[]>()
  const store: SessionStore = {
    async load(id) {
      return [...(stored.get(id) ?? [])]
    },
    async append(id, event) {
      const events = stored.get(id) ?? []
      events.push(event)
      stored.set(id, events)
    },
    async list() {
      return [...stored.keys()]
    },
    async flush() {},
  }
  const first = new Context()
  await first.plugin(EaCoreKernel, { llm: idleLlm, store })
  const agent = await first.agents.create({ sessionId: 'goal-session' })
  await first.goals.create(agent, { objective: 'persist me', maxGoalRounds: 2 })
  await first.goals.pause(agent)
  assert.equal(first.goals.get('goal-session')?.phase, 'paused')
  await first.fiber.dispose()

  const second = new Context()
  await second.plugin(EaCoreKernel, { llm: idleLlm, store })
  await second.agents.create({ sessionId: 'goal-session' })
  const restored = second.goals.get('goal-session')
  assert.equal(restored?.objective, 'persist me')
  assert.equal(restored?.phase, 'paused')
  assert.equal(restored?.maxGoalRounds, 2)
  await second.fiber.dispose()
})
