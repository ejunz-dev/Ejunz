import assert from 'node:assert/strict'
import test from 'node:test'
import { Context } from '@ejunz/cordis'
import { EaCoreKernel } from '../src/index.ts'
import type { LlmChunk, LlmProvider, LlmRequest } from '../src/contracts/llm.ts'
import type { SessionEvent } from '../src/contracts/session.ts'
import type { UserMessage } from '../src/bus.ts'
import type { Agent } from '../src/kernel/agent.ts'

function userMessage(text: string): UserMessage {
  return {
    id: globalThis.crypto.randomUUID(),
    role: 'user',
    content: [{ type: 'text', text }],
    source: { kind: 'test' },
  }
}

async function collect<T>(iterable: AsyncIterable<T>): Promise<T[]> {
  const values: T[] = []
  for await (const value of iterable) values.push(value)
  return values
}

const idleLlm: LlmProvider = {
  async *stream() {
    yield { type: 'done', stopReason: 'end_turn' as const }
  },
}

test('session flush runs the store checkpoint and session/flush listeners', async () => {
  const flushed: string[] = []
  const store = {
    async load(): Promise<SessionEvent[]> { return [] },
    async append(): Promise<void> {},
    async flush(): Promise<void> { flushed.push('store') },
  }
  const ctx = new Context()
  await ctx.plugin(EaCoreKernel, { llm: idleLlm, store })
  ctx.on('session/flush', async (session) => {
    flushed.push(`event:${session.id}`)
  })
  const agent = await ctx.agents.create()
  await agent.session.flush()
  assert.deepEqual(flushed, ['store', `event:${agent.session.id}`])
  await ctx.fiber.dispose()
})

test('agent status and inbox deliver steering at the next step', async () => {
  const ctx = new Context()
  let agent!: Agent
  let calls = 0
  const provider: LlmProvider = {
    async *stream() {
      calls += 1
      if (calls === 1) {
        agent.steer(userMessage('steer now'))
        yield { type: 'text', text: 'first' }
        yield { type: 'done', stopReason: 'end_turn' }
        return
      }
      yield { type: 'text', text: 'second' }
      yield { type: 'done', stopReason: 'end_turn' }
    },
  }
  await ctx.plugin(EaCoreKernel, { llm: provider })
  agent = await ctx.agents.create()

  const statuses: string[] = []
  const inserted: string[] = []
  const claimed: string[] = []
  agent.ctx.on('agent/status', ({ status }) => statuses.push(status))
  agent.ctx.on('agent/inbox/inserted', ({ message }) => inserted.push(message.content[0]?.type === 'text' ? message.content[0].text : ''))
  agent.ctx.on('agent/inbox/claimed', ({ message }) => claimed.push(message.content[0]?.type === 'text' ? message.content[0].text : ''))

  await collect(ctx.agentLoop.run(agent, 'hello'))
  assert.deepEqual(statuses, ['running', 'idle'])
  assert.equal(agent.status, 'idle')
  assert.deepEqual(inserted, ['hello', 'steer now'])
  assert.deepEqual(claimed, ['hello', 'steer now'])
  assert.equal(calls, 2)

  const userTexts = agent.session.history
    .filter((event) => event.type === 'user/message' && event.source?.kind !== 'runtime-context')
    .map((event) => event.type === 'user/message' ? event.content[0]?.type === 'text' ? event.content[0].text : '' : '')
  assert.deepEqual(userTexts, ['hello', 'steer now'])
  await ctx.fiber.dispose()
})

test('system-prompt/assemble and variables shape the model request', async () => {
  const requests: LlmRequest[] = []
  const provider: LlmProvider = {
    async *stream(request) {
      requests.push(request)
      yield { type: 'text', text: 'ok' }
      yield { type: 'done', stopReason: 'end_turn' }
    },
  }
  const ctx = new Context()
  await ctx.plugin(EaCoreKernel, { llm: provider, systemPrompt: 'base prompt' })
  ctx.systemPrompt.add({ name: 'extra', order: 1, text: 'hello {{name}}' })
  ctx.systemPrompt.setVariable('name', 'world')

  let observedAgent: Agent | undefined
  ctx.on('system-prompt/assemble', async (assembly, context, next) => {
    observedAgent = context.scope as Agent
    const result = await next()
    result.sections.push({ name: 'injected', text: 'injected by waterfall' })
    return result
  })

  const agent = await ctx.agents.create()
  await collect(ctx.agentLoop.run(agent, 'hi'))
  assert.equal(observedAgent, agent)
  assert.match(requests[0]!.system ?? '', /hello world/)
  assert.match(requests[0]!.system ?? '', /injected by waterfall/)
  await ctx.fiber.dispose()
})

test('LLM adapter registry lists and disposes providers', async () => {
  const ctx = new Context()
  let updates = 0
  ctx.on('llm/adapters-updated', () => {
    updates += 1
  })
  await ctx.plugin(EaCoreKernel, { llm: idleLlm })
  const other: LlmProvider = {
    async *stream() {
      yield { type: 'text', text: 'other' } satisfies LlmChunk
      yield { type: 'done', stopReason: 'end_turn' } satisfies LlmChunk
    },
  }
  const dispose = ctx.llm.register('other', other)
  assert.deepEqual(ctx.llm.listProviders().map((provider) => provider.name).sort(), ['default', 'other'])
  assert.equal(updates, 1)

  const chunks = await collect(ctx.llm.stream(
    { provider: 'other', messages: [], tools: [] },
    new AbortController().signal,
  ))
  assert.equal(chunks[0]?.type === 'text' ? chunks[0].text : '', 'other')

  dispose()
  assert.deepEqual(ctx.llm.listProviders().map((provider) => provider.name), ['default'])
  assert.equal(updates, 2)
  await ctx.fiber.dispose()
})

test('LLM service retries a stream that fails before its first chunk', async () => {
  let attempts = 0
  const provider: LlmProvider = {
    async *stream() {
      attempts += 1
      if (attempts === 1) throw new Error('transient')
      yield { type: 'text', text: 'recovered' } satisfies LlmChunk
      yield { type: 'done', stopReason: 'end_turn' } satisfies LlmChunk
    },
  }
  const ctx = new Context()
  await ctx.plugin(EaCoreKernel, { llm: provider, llmRetries: 1 })
  const chunks = await collect(ctx.llm.stream({ messages: [], tools: [] }, new AbortController().signal))
  assert.equal(attempts, 2)
  assert.equal(chunks[0]?.type === 'text' ? chunks[0].text : '', 'recovered')
  await ctx.fiber.dispose()
})

test('agent/pre-step can reject a turn without calling the model', async () => {
  let calls = 0
  const provider: LlmProvider = {
    async *stream() {
      calls += 1
      yield { type: 'done', stopReason: 'end_turn' }
    },
  }
  const ctx = new Context()
  await ctx.plugin(EaCoreKernel, { llm: provider })
  ctx.on('agent/pre-step', async (_payload, next) => {
    await next()
    return { kind: 'reject' }
  })
  const agent = await ctx.agents.create()
  const events = await collect(ctx.agentLoop.run(agent, 'hello'))
  assert.equal(calls, 0)
  assert.equal(events.at(-1)?.type, 'turn/end')
  assert.deepEqual(agent.session.history.map((event) => event.type), ['turn/start', 'turn/end'])
  const end = agent.session.history.at(-1)
  assert.equal(end?.type === 'turn/end' ? end.reason : '', 'rejected')
  await ctx.fiber.dispose()
})

test('agent/pre-step can replace the messages entering a step', async () => {
  const requests: LlmRequest[] = []
  const provider: LlmProvider = {
    async *stream(request) {
      requests.push(request)
      yield { type: 'text', text: 'ok' }
      yield { type: 'done', stopReason: 'end_turn' }
    },
  }
  const ctx = new Context()
  await ctx.plugin(EaCoreKernel, { llm: provider })
  ctx.on('agent/pre-step', async (_payload, next) => {
    await next()
    return { kind: 'enter', messages: [userMessage('rewritten')] }
  })
  const agent = await ctx.agents.create()
  await collect(ctx.agentLoop.run(agent, 'hello'))
  const userText = requests[0]!.messages.find((message) => message.role === 'user')
  assert.ok(userText && userText.role === 'user')
  assert.equal(userText.content[0]?.type === 'text' ? userText.content[0].text : '', 'rewritten')
  const stored = agent.session.history.find((event) => event.type === 'user/message')
  assert.equal(stored?.type === 'user/message' && stored.content[0]?.type === 'text' ? stored.content[0].text : '', 'rewritten')
  assert.deepEqual(stored?.type === 'user/message' ? stored.source : undefined, { kind: 'test' })
  await ctx.fiber.dispose()
})

test('approval/request waterfall can claim an ask decision', async () => {
  const ctx = new Context()
  let handlerCalls = 0
  await ctx.plugin(EaCoreKernel, {
    llm: idleLlm,
    policy: { authorize: () => 'ask' },
    approval: {
      async request() {
        handlerCalls += 1
        return false
      },
    },
  })
  let seenTool = ''
  ctx.on('approval/request', async (request, next) => {
    seenTool = request.toolName
    return 'allowed-once'
  })
  ctx.tools.register(
    { name: 'echo', description: 'Echo', parameters: { type: 'object', properties: {} } },
    async () => 'ran',
  )
  const result = await ctx.tools.executeByName('echo', {}, {
    sessionId: 's',
    agentId: 'a',
    callId: 'c',
    signal: new AbortController().signal,
  })
  assert.equal(handlerCalls, 0)
  assert.equal(seenTool, 'echo')
  assert.equal(result.content[0]?.type === 'text' ? result.content[0].text : '', 'ran')
  await ctx.fiber.dispose()
})

test('concurrency-safe tool batches run in parallel and keep result order', async () => {
  let calls = 0
  const provider: LlmProvider = {
    async *stream() {
      calls += 1
      if (calls === 1) {
        yield { type: 'tool-call', call: { id: 'a', name: 'slow_a', arguments: {} } }
        yield { type: 'tool-call', call: { id: 'b', name: 'slow_b', arguments: {} } }
        yield { type: 'done', stopReason: 'tool_calls' }
        return
      }
      yield { type: 'text', text: 'done' }
      yield { type: 'done', stopReason: 'end_turn' }
    },
  }
  const ctx = new Context()
  await ctx.plugin(EaCoreKernel, { llm: provider, toolConcurrency: 2 })
  let active = 0
  let maxActive = 0
  const register = (name: string): void => {
    ctx.tools.register(
      {
        name,
        description: name,
        parameters: { type: 'object', properties: {} },
        concurrencySafe: true,
      },
      async () => {
        active += 1
        maxActive = Math.max(maxActive, active)
        await new Promise((resolve) => setTimeout(resolve, 40))
        active -= 1
        return name
      },
    )
  }
  register('slow_a')
  register('slow_b')
  const agent = await ctx.agents.create()
  await collect(ctx.agentLoop.run(agent, 'hi'))
  assert.equal(maxActive, 2)
  const results = agent.session.history
    .filter((event) => event.type === 'tool/result')
    .map((event) => event.type === 'tool/result' ? event.callId : '')
  assert.deepEqual(results, ['a', 'b'])
  await ctx.fiber.dispose()
})

test('agent/session-start fires with the startup source when an agent is created', async () => {
  const ctx = new Context()
  await ctx.plugin(EaCoreKernel, { llm: idleLlm })
  const seen: string[] = []
  ctx.on('agent/session-start', ({ agent, source }) => seen.push(`${source}:${agent.id}`))
  const agent = await ctx.agents.create()
  assert.deepEqual(seen, [`startup:${agent.id}`])
  await ctx.fiber.dispose()
})

test('agent/request can switch provider and model before streaming', async () => {
  const otherRequests: LlmRequest[] = []
  const defaultProvider: LlmProvider = {
    async *stream() {
      throw new Error('default provider should not be used')
    },
  }
  const other: LlmProvider = {
    async *stream(request) {
      otherRequests.push(request)
      yield { type: 'text', text: 'other' }
      yield { type: 'done', stopReason: 'end_turn' }
    },
  }
  const ctx = new Context()
  await ctx.plugin(EaCoreKernel, { llm: defaultProvider })
  ctx.llm.register('other', other)
  ctx.on('agent/request', async (_payload, next) => {
    const config = await next()
    return { ...config, provider: 'other', model: 'other-model' }
  })
  const agent = await ctx.agents.create()
  await collect(ctx.agentLoop.run(agent, 'hi'))
  assert.equal(otherRequests.length, 1)
  assert.equal(otherRequests[0]!.provider, 'other')
  assert.equal(otherRequests[0]!.model, 'other-model')
  await ctx.fiber.dispose()
})

test('agent/request-error can retry a request that produced no output', async () => {
  let attempts = 0
  const provider: LlmProvider = {
    async *stream() {
      attempts += 1
      if (attempts === 1) throw new Error('transient')
      yield { type: 'text', text: 'recovered' }
      yield { type: 'done', stopReason: 'end_turn' }
    },
  }
  const ctx = new Context()
  await ctx.plugin(EaCoreKernel, { llm: provider })
  let failures = 0
  ctx.on('agent/request-error', async (payload, next) => {
    failures += 1
    assert.match(payload.failure.message, /transient/)
    return { kind: 'retry' }
  })
  const agent = await ctx.agents.create()
  await collect(ctx.agentLoop.run(agent, 'hi'))
  assert.equal(failures, 1)
  assert.equal(attempts, 2)
  await ctx.fiber.dispose()
})

test('agent/turn-stopping can steer before the turn closes', async () => {
  let calls = 0
  const ctx = new Context()
  let agent!: Agent
  const provider: LlmProvider = {
    async *stream() {
      calls += 1
      if (calls === 1) {
        yield { type: 'text', text: 'first' }
        yield { type: 'done', stopReason: 'end_turn' }
        return
      }
      yield { type: 'text', text: 'second' }
      yield { type: 'done', stopReason: 'end_turn' }
    },
  }
  await ctx.plugin(EaCoreKernel, { llm: provider })
  agent = await ctx.agents.create()
  let steered = false
  ctx.on('agent/turn-stopping', () => {
    if (steered) return
    steered = true
    agent.steer(userMessage('one more step'))
  })
  const events = await collect(ctx.agentLoop.run(agent, 'hello'))
  assert.equal(calls, 2)
  assert.equal(steered, true)
  assert.equal(agent.status, 'idle')
  assert.equal(events.at(-1)?.type, 'turn/end')
  await ctx.fiber.dispose()
})

test('session log records the system prompt and request header for a step', async () => {
  const ctx = new Context()
  await ctx.plugin(EaCoreKernel, {
    llm: {
      async *stream() {
        yield { type: 'text', text: 'ok' }
        yield { type: 'done', stopReason: 'end_turn' }
      },
    },
    systemPrompt: 'base prompt',
    model: 'configured-model',
  })
  const agent = await ctx.agents.create()
  await collect(ctx.agentLoop.run(agent, 'hi'))
  const system = agent.session.history.find((event) => event.type === 'system/message')
  assert.equal(system?.type === 'system/message' ? system.text : '', 'base prompt')
  const header = agent.session.history.find((event) => event.type === 'request/header')
  assert.equal(header?.type === 'request/header' ? header.provider : '', 'default')
  assert.equal(header?.type === 'request/header' ? header.model : '', 'configured-model')
  await ctx.fiber.dispose()
})
