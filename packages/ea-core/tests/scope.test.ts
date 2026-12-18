import assert from 'node:assert/strict'
import test from 'node:test'
import { Context } from '@ejunz/cordis'
import { createScope, scopeTarget } from '../src/kernel/scope.ts'
import type { Scoped } from '../src/kernel/scope.ts'
import { EaCoreKernel } from '../src/index.ts'
import type { LlmProvider } from '../src/contracts/llm.ts'

declare module '@ejunz/cordis' {
  interface Events {
    'test/scoped'(this: Scoped<object>, value: number): void
  }
}

const idleLlm: LlmProvider = {
  async *stream() {
    yield { type: 'done', stopReason: 'end_turn' as const }
  },
}

test('scope routes events to matching scopes and their ancestors', async () => {
  const ctx = new Context()
  const parentKey = {}
  const childKey = {}
  const siblingKey = {}
  const parent = createScope(ctx, parentKey)
  const child = createScope(ctx, childKey, { parent: parentKey })
  const sibling = createScope(ctx, siblingKey)
  const seen: string[] = []

  parent.ctx.on('test/scoped', (value) => seen.push(`parent:${value}`))
  child.ctx.on('test/scoped', (value) => seen.push(`child:${value}`))
  sibling.ctx.on('test/scoped', (value) => seen.push(`sibling:${value}`))
  ctx.on('test/scoped', (value) => seen.push(`global:${value}`))

  ctx.emit(scopeTarget({}, childKey), 'test/scoped', 1)
  assert.deepEqual(seen, ['parent:1', 'child:1', 'global:1'])

  seen.length = 0
  ctx.emit(scopeTarget({}, siblingKey), 'test/scoped', 2)
  assert.deepEqual(seen, ['sibling:2', 'global:2'])

  await child.dispose()
  seen.length = 0
  ctx.emit(scopeTarget({}, childKey), 'test/scoped', 3)
  assert.deepEqual(seen, ['parent:3', 'global:3'])

  await sibling.dispose()
  await parent.dispose()
  await ctx.fiber.dispose()
})

test('agent events are delivered only to the owning agent scope', async () => {
  const ctx = new Context()
  await ctx.plugin(EaCoreKernel, { llm: idleLlm })
  const first = await ctx.agents.create()
  const second = await ctx.agents.create()
  const seen: string[] = []

  first.ctx.on('agent/pre-step', (payload, next) => {
    seen.push(`first:${payload.step}`)
    return next()
  })
  second.ctx.on('agent/pre-step', (payload, next) => {
    seen.push(`second:${payload.step}`)
    return next()
  })
  ctx.on('agent/pre-step', (payload, next) => {
    seen.push(`global:${payload.step}`)
    return next()
  })

  for await (const _event of ctx.agentLoop.run(first, 'hello')) {
    // drain
  }
  assert.deepEqual(seen, ['first:0', 'global:0'])

  await ctx.fiber.dispose()
})

test('tool events are scoped to the agent named by the call context', async () => {
  const ctx = new Context()
  await ctx.plugin(EaCoreKernel, { llm: idleLlm })
  const first = await ctx.agents.create()
  const second = await ctx.agents.create()
  ctx.tools.register(
    { name: 'echo', description: 'Echo arguments', parameters: { type: 'object', properties: {} } },
    async () => 'ok',
  )
  const seen: string[] = []

  first.ctx.on('tools/pre-execute', async (_exec, next) => {
    seen.push('first')
    return await next()
  })
  second.ctx.on('tools/pre-execute', async (_exec, next) => {
    seen.push('second')
    return await next()
  })
  ctx.on('tools/pre-execute', async (_exec, next) => {
    seen.push('global')
    return await next()
  })

  await ctx.tools.executeByName('echo', {}, {
    sessionId: first.session.id,
    agentId: first.id,
    callId: 'call-1',
    signal: new AbortController().signal,
  })
  assert.deepEqual(seen, ['first', 'global'])

  await ctx.fiber.dispose()
})
