import assert from 'node:assert/strict'
import test from 'node:test'
import { Context } from '@ejunz/cordis'
import { EaCoreKernel } from '../src/index.ts'
import type { EaCoreConfig } from '../src/index.ts'
import type { LlmChunk, LlmProvider, LlmRequest } from '../src/contracts/llm.ts'
import type { ToolSource } from '../src/contracts/tool.ts'
import type { SessionEvent } from '../src/contracts/session.ts'

function makeProvider(handler: (request: LlmRequest) => LlmChunk[]) {
  const requests: LlmRequest[] = []
  const provider: LlmProvider = {
    async *stream(request) {
      requests.push(request)
      for (const chunk of handler(request)) yield chunk
    },
  }
  return { provider, requests }
}

async function mountKernel(options: EaCoreConfig): Promise<Context> {
  const ctx = new Context()
  await ctx.plugin(EaCoreKernel, options)
  return ctx
}

async function collect<T>(iterable: AsyncIterable<T>): Promise<T[]> {
  const values: T[] = []
  for await (const value of iterable) values.push(value)
  return values
}

test('pure chat agent works with no tools', async () => {
  const { provider, requests } = makeProvider(() => [
    { type: 'text', text: 'Hello' },
    { type: 'done', stopReason: 'end_turn' },
  ])
  const core = await mountKernel({ llm: provider, systemPrompt: 'base prompt' })
  const agent = await core.agents.create()

  const events = await collect(core.agentLoop.run(agent, 'hi'))

  assert.equal(requests.length, 1)
  assert.equal(requests[0]!.tools.length, 0)
  assert.equal(requests[0]!.system, 'base prompt')
  assert.deepEqual(events.map((event) => event.type), ['turn/start', 'text/delta', 'turn/end'])
  assert.deepEqual(agent.session.history.map((event) => event.type), [
    'turn/start',
    'user/message',
    'user/message',
    'step/start',
    'system/message',
    'request/header',
    'assistant/message',
    'step/end',
    'turn/end',
  ])
})

test('in-process tool is called and its result returns to the model', async () => {
  let calls = 0
  const { provider, requests } = makeProvider((request) => {
    calls += 1
    if (calls === 1) {
      return [
        { type: 'tool-call', call: { id: 'call-1', name: 'echo', arguments: { text: 'ping' } } },
        { type: 'done', stopReason: 'tool_calls' },
      ]
    }
    assert.equal(request.messages.at(-1)!.role, 'tool')
    return [
      { type: 'text', text: 'Done' },
      { type: 'done', stopReason: 'end_turn' },
    ]
  })

  const core = await mountKernel({ llm: provider })
  const seen: string[] = []
  core.tools.register(
    {
      name: 'echo',
      description: 'Echo text',
      parameters: {
        type: 'object',
        properties: { text: { type: 'string' } },
        required: ['text'],
      },
    },
    async (args) => {
      seen.push(String(args.text))
      return `echo:${args.text}`
    },
  )
  const agent = await core.agents.create()
  const events = await collect(core.agentLoop.run(agent, 'hi'))

  assert.deepEqual(seen, ['ping'])
  assert.equal(requests[0]!.tools[0]!.name, 'echo')
  assert.equal(requests[1]!.messages.at(-1)!.role, 'tool')
  assert.deepEqual(
    events.filter((event) => event.type === 'tool/call').map((event) => event.name),
    ['echo'],
  )
  assert.equal(agent.session.history.filter((event) => event.type === 'tool/result').length, 1)
})

test('a ToolSource supplies tools through the same interface', async () => {
  let calls = 0
  const { provider, requests } = makeProvider(() => {
    calls += 1
    if (calls === 1) {
      return [
        { type: 'tool-call', call: { id: 'call-1', name: 'host_tool', arguments: {} } },
        { type: 'done', stopReason: 'tool_calls' },
      ]
    }
    return [
      { type: 'text', text: 'Done' },
      { type: 'done', stopReason: 'end_turn' },
    ]
  })
  const source: ToolSource = {
    async catalog() {
      return [
        {
          name: 'host_tool',
          description: 'Host-side tool',
          parameters: { type: 'object', properties: {} },
        },
      ]
    },
    async call(name, _args, context) {
      return { content: [{ type: 'text', text: `${name}@${context.sessionId}` }] }
    },
  }

  const core = await mountKernel({ llm: provider })
  core.ToolSource(source)
  const agent = await core.agents.create()
  const events = await collect(core.agentLoop.run(agent, 'hi'))

  const toolResult = events.find((event) => event.type === 'tool/result')
  assert.ok(toolResult && toolResult.type === 'tool/result')
  assert.equal(toolResult.isError, undefined)
  assert.match(toolResult.content[0]!.type === 'text' ? toolResult.content[0]!.text : '', new RegExp(agent.session.id))
  assert.equal(requests.length, 2)
  assert.equal(requests[1]!.messages.at(-1)!.role, 'tool')
})

test('policy denial becomes an error tool result and fails closed without an approval handler', async () => {
  let calls = 0
  const { provider } = makeProvider(() => {
    calls += 1
    if (calls === 1) {
      return [
        { type: 'tool-call', call: { id: 'call-1', name: 'danger', arguments: {} } },
        { type: 'done', stopReason: 'tool_calls' },
      ]
    }
    return [
      { type: 'text', text: 'Cannot use that tool.' },
      { type: 'done', stopReason: 'end_turn' },
    ]
  })
  const core = await mountKernel({
    llm: provider,
    policy: { authorize: () => 'ask' },
  })
  core.tools.register(
    { name: 'danger', description: 'Dangerous tool', parameters: { type: 'object', properties: {} } },
    async () => 'should not run',
  )
  const agent = await core.agents.create()
  const events = await collect(core.agentLoop.run(agent, 'hi'))
  const toolResult = events.find((event) => event.type === 'tool/result')
  assert.ok(toolResult && toolResult.type === 'tool/result')
  assert.equal(toolResult.isError, true)
  assert.equal(calls, 2)
})

test('invalid tool arguments never reach the handler', async () => {
  let calls = 0
  const { provider } = makeProvider(() => {
    calls += 1
    if (calls === 1) {
      return [
        { type: 'tool-call', call: { id: 'call-1', name: 'echo', arguments: { text: 42 } } },
        { type: 'done', stopReason: 'tool_calls' },
      ]
    }
    return [
      { type: 'text', text: 'Done' },
      { type: 'done', stopReason: 'end_turn' },
    ]
  })
  const core = await mountKernel({ llm: provider })
  let ran = false
  core.tools.register(
    {
      name: 'echo',
      description: 'Echo text',
      parameters: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
    },
    async () => {
      ran = true
      return 'echo'
    },
  )
  const agent = await core.agents.create()
  const events = await collect(core.agentLoop.run(agent, 'hi'))
  assert.equal(ran, false)
  const toolResult = events.find((event) => event.type === 'tool/result')
  assert.ok(toolResult && toolResult.type === 'tool/result')
  assert.equal(toolResult.isError, true)
})

test('approval handler can allow an ask decision', async () => {
  let calls = 0
  const { provider } = makeProvider(() => {
    calls += 1
    if (calls === 1) {
      return [
        { type: 'tool-call', call: { id: 'call-1', name: 'danger', arguments: {} } },
        { type: 'done', stopReason: 'tool_calls' },
      ]
    }
    return [
      { type: 'text', text: 'Done' },
      { type: 'done', stopReason: 'end_turn' },
    ]
  })
  const answers: string[] = []
  const core = await mountKernel({
    llm: provider,
    policy: { authorize: () => 'ask' },
    approval: {
      request: async (request) => {
        answers.push(request.declaration.name)
        return true
      },
    },
  })
  core.tools.register(
    { name: 'danger', description: 'Dangerous tool', parameters: { type: 'object', properties: {} } },
    async () => 'ran',
  )
  const agent = await core.agents.create()
  const events = await collect(core.agentLoop.run(agent, 'hi'))
  assert.deepEqual(answers, ['danger'])
  const toolResult = events.find((event) => event.type === 'tool/result')
  assert.ok(toolResult && toolResult.type === 'tool/result')
  assert.equal(toolResult.isError, undefined)
})

test('session store persists and restores history', async () => {
  const stored = new Map<string, SessionEvent[]>()
  const store = {
    async load(sessionId: string) {
      return [...(stored.get(sessionId) ?? [])]
    },
    async append(sessionId: string, event: SessionEvent) {
      const list = stored.get(sessionId) ?? []
      list.push(event)
      stored.set(sessionId, list)
    },
  }
  const first = makeProvider(() => [
    { type: 'text', text: 'one' },
    { type: 'done', stopReason: 'end_turn' },
  ])
  const core = await mountKernel({ llm: first.provider, store })
  const agent = await core.agents.create()
  await collect(core.agentLoop.run(agent, 'hello'))

  const second = makeProvider(() => [
    { type: 'text', text: 'two' },
    { type: 'done', stopReason: 'end_turn' },
  ])
  const core2 = await mountKernel({ llm: second.provider, store })
  const agent2 = await core2.agents.create({ sessionId: agent.session.id })
  await collect(core2.agentLoop.run(agent2, 'again'))

  assert.equal(agent2.session.history.length, 17)
  assert.equal(second.requests[0]!.messages.length, 4)
})

test('kernel services are mounted on a Cordis context', async () => {
  const { provider } = makeProvider(() => [
    { type: 'text', text: 'ok' },
    { type: 'done', stopReason: 'end_turn' },
  ])
  const core = await mountKernel({ llm: provider })
  for (const name of ['tools', 'sessions', 'sessionProjections', 'sessionQuery', 'agents', 'systemPrompt', 'llm', 'agentLoop', 'approval', 'settings', 'credentials', 'commands', 'skills', 'goals', 'subagents', 'workflowEngine', 'storageDomain', 'sessionTelemetry', 'dynamicCordisRunner', 'cordisInspect', 'attachments', 'spillStore', 'connections']) {
    assert.ok(core.get(name) !== undefined, `missing Cordis service ${name}`)
  }
  assert.equal(typeof core.ToolSource, 'function')
})
