import assert from 'node:assert/strict'
import test from 'node:test'
import type { LlmChunk, LlmProvider, LlmRequest } from '../src/contracts/llm.ts'
import type { ToolSource } from '../src/contracts/tool.ts'
import { Runtime } from '../src/index.ts'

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

async function collect<T>(iterable: AsyncIterable<T>): Promise<T[]> {
  const values: T[] = []
  for await (const value of iterable) values.push(value)
  return values
}

test('Runtime starts the kernel and runs a chat turn', async () => {
  const { provider, requests } = makeProvider(() => [
    { type: 'text', text: 'Hello' },
    { type: 'done', stopReason: 'end_turn' },
  ])
  const runtime = new Runtime({ llm: provider, systemPrompt: 'base prompt' })
  assert.throws(() => runtime.agents, /not started/)

  await runtime.start()
  const agent = await runtime.agents.create()
  const events = await collect(runtime.send(agent.id, 'hi'))

  assert.equal(requests.length, 1)
  assert.equal(requests[0]!.system, 'base prompt')
  assert.equal(requests[0]!.tools.length, 0)
  assert.deepEqual(events.map((event) => event.type), ['turn/start', 'text/delta', 'turn/end'])
  await runtime.dispose()
})

test('Runtime attaches configured tool sources', async () => {
  let calls = 0
  const { provider } = makeProvider(() => {
    calls += 1
    if (calls === 1) {
      return [
        { type: 'tool-call', call: { id: 'call-1', name: 'echo', arguments: { text: 'ping' } } },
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
          name: 'echo',
          description: 'Echo text',
          parameters: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
        },
      ]
    },
    async call(name, args) {
      return `${name}:${String(args.text)}`
    },
  }
  const runtime = new Runtime({ llm: provider, tools: [source] })
  await runtime.start()
  const agent = await runtime.agents.create()
  const events = await collect(runtime.send(agent.id, 'hi'))
  const result = events.find((event) => event.type === 'tool/result')
  assert.ok(result && result.type === 'tool/result')
  assert.equal(result.isError, undefined)
  assert.equal(result.content[0]!.type === 'text' ? result.content[0]!.text : '', 'echo:ping')
  await runtime.dispose()
})
