import assert from 'node:assert/strict'
import test from 'node:test'
import { Context } from '@ejunz/cordis'
import { EaCoreKernel } from '../src/index.ts'
import type { LlmChunk, LlmProvider, LlmRequest } from '../src/contracts/llm.ts'

function providerOf(text: string): LlmProvider {
  return {
    async *stream() {
      yield { type: 'text', text } satisfies LlmChunk
      yield { type: 'done', stopReason: 'end_turn' } satisfies LlmChunk
    },
  }
}

const context = () => ({
  sessionId: 's',
  agentId: 'a',
  callId: 'c',
  signal: new AbortController().signal,
})

function resultText(result: { content: Array<{ type: string; text?: string }> }): string {
  return result.content[0]?.type === 'text' ? result.content[0].text ?? '' : ''
}

test('tools pre/post-execute waterfalls wrap tool execution', async () => {
  const ctx = new Context()
  await ctx.plugin(EaCoreKernel, { llm: providerOf('ok') })
  ctx.tools.register(
    { name: 'echo', description: 'Echo text', parameters: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } },
    async (args) => `echo:${String(args.text)}`,
  )

  const seen: string[] = []
  const results: string[] = []
  ctx.on('tools/pre-execute', async (exec, next) => {
    seen.push(`pre:${exec.name}`)
    return await next()
  })
  ctx.on('tools/execute', async (exec, next) => {
    seen.push(`execute:${exec.name}`)
    const value = await next()
    return typeof value === 'string' ? `${value}!` : value
  })
  ctx.on('tools/post-execute', async (_exec, _result, next) => {
    const accepted = await next()
    return { ...accepted, content: [{ type: 'text', text: `wrapped:${resultText(accepted)}` }] }
  })
  ctx.on('tools/result', (_exec, result) => {
    results.push(resultText(result))
  })

  const result = await ctx.tools.executeByName('echo', { text: 'hi' }, context())
  assert.equal(resultText(result), 'wrapped:echo:hi!')
  assert.deepEqual(seen, ['pre:echo', 'execute:echo'])
  assert.deepEqual(results, ['wrapped:echo:hi!'])
  await ctx.fiber.dispose()
})

test('tools/pre-execute can deny, and next() falls back to kernel policy', async () => {
  const ctx = new Context()
  await ctx.plugin(EaCoreKernel, {
    llm: providerOf('ok'),
    policy: { authorize: () => 'deny' },
  })
  ctx.tools.register(
    { name: 'danger', description: 'Dangerous', parameters: { type: 'object', properties: {} } },
    async () => 'ran',
  )
  ctx.on('tools/pre-execute', async (exec, next) => {
    if (exec.name === 'danger') return { kind: 'deny', reason: 'blocked by test listener' }
    return await next()
  })

  await assert.rejects(ctx.tools.executeByName('danger', {}, context()), /blocked by test listener/)
  await ctx.fiber.dispose()
})

test('agent, session, and turn Cordis events fire in order', async () => {
  const ctx = new Context()
  await ctx.plugin(EaCoreKernel, { llm: providerOf('hello') })
  const events: string[] = []
  ctx.on('agent/created', () => events.push('agent/created'))
  ctx.on('session/event', (_session, event) => events.push(`session:${event.type}`))
  ctx.on('turn/start', () => events.push('turn/start'))
  ctx.on('turn/end', (event) => events.push(`turn/end:${event.stopReason}`))

  const agent = await ctx.agents.create()
  for await (const _event of ctx.agentLoop.run(agent, 'hi')) {
    // drain
  }

  assert.deepEqual(events, [
    'agent/created',
    'session:turn/start',
    'turn/start',
    'session:user/message',
    'session:user/message',
    'session:step/start',
    'session:system/message',
    'session:request/header',
    'session:assistant/message',
    'session:step/end',
    'session:turn/end',
    'turn/end:end_turn',
  ])
  await ctx.fiber.dispose()
})

test('tools/change fires when tools are registered or sources attached', async () => {
  const ctx = new Context()
  await ctx.plugin(EaCoreKernel, { llm: providerOf('ok') })
  let changes = 0
  ctx.on('tools/change', () => {
    changes += 1
  })
  const disposeTool = ctx.tools.register(
    { name: 'noop', description: 'No-op', parameters: { type: 'object', properties: {} } },
    async () => 'ok',
  )
  const source = {
    async catalog() { return [] },
    async call() { return 'ok' },
  }
  const disposeSource = ctx.ToolSource(source)
  disposeTool()
  disposeSource()
  assert.equal(changes, 4)
  await ctx.fiber.dispose()
})


test('agent/session/system-prompt and llm events fire', async () => {
  const ctx = new Context()
  await ctx.plugin(EaCoreKernel, { llm: providerOf('hello') })
  const events: string[] = []
  ctx.on('session/created', () => events.push('session/created'))
  ctx.on('system-prompt/change', () => events.push('system-prompt/change'))
  ctx.on('agent/pre-step', (payload, next) => {
    events.push(`pre-step:${payload.step}`)
    return next()
  })
  ctx.on('llm/stream', (_request, _signal, next) => {
    events.push('llm/stream')
    return next()
  })
  ctx.on('agent/disposed', () => events.push('agent/disposed'))
  ctx.on('session/disposed', () => events.push('session/disposed'))

  const agent = await ctx.agents.create()
  ctx.systemPrompt.add({ name: 'extra', text: 'extra' })
  for await (const _event of ctx.agentLoop.run(agent, 'hi')) {
    // drain
  }
  ctx.agents.remove(agent.id)
  await ctx.sessions.remove(agent.session.id)

  assert.deepEqual(events, [
    'session/created',
    'system-prompt/change',
    'pre-step:0',
    'llm/stream',
    'agent/disposed',
    'session/disposed',
  ])
  await ctx.fiber.dispose()
})

test('agent/error fires when the model stream reports an error', async () => {
  const ctx = new Context()
  const llm: LlmProvider = {
    async *stream() {
      yield { type: 'error', message: 'boom' }
    },
  }
  await ctx.plugin(EaCoreKernel, { llm })
  let observed: unknown
  ctx.on('agent/error', (_agent, error) => {
    observed = error
  })
  const agent = await ctx.agents.create()
  for await (const _event of ctx.agentLoop.run(agent, 'hi')) {
    // drain
  }
  assert.match(String(observed instanceof Error ? observed.message : observed), /boom/)
  await ctx.fiber.dispose()
})
