import assert from 'node:assert/strict'
import test from 'node:test'
import { Context } from '@ejunz/cordis'
import { EaCoreKernel, SubagentTools, WorkflowTools } from '../src/index.ts'
import type { LlmProvider } from '../src/contracts/llm.ts'

const idleLlm: LlmProvider = {
  async *stream() {
    yield { type: 'done', stopReason: 'end_turn' as const }
  },
}

test('the optional subagent tool delegates to ctx.subagents', async () => {
  const provider: LlmProvider = {
    async *stream() {
      yield { type: 'text', text: 'child reply' }
      yield { type: 'done', stopReason: 'end_turn' }
    },
  }
  const ctx = new Context()
  await ctx.plugin(EaCoreKernel, { llm: provider })
  await ctx.plugin(SubagentTools)
  const parent = await ctx.agents.create()
  const result = await ctx.tools.executeByName('subagent', {
    prompt: 'hi child',
    label: 'child',
  }, {
    sessionId: parent.session.id,
    agentId: parent.id,
    callId: 'c',
    signal: new AbortController().signal,
  })
  const summary = JSON.parse(result.content[0]?.type === 'text' ? result.content[0].text : '{}') as {
    provider?: string
    stopReason?: string
    content?: Array<{ type: string; text?: string }>
  }
  assert.equal(summary.provider, 'in-process')
  assert.equal(summary.stopReason, 'end_turn')
  assert.equal(summary.content?.[0]?.type, 'text')
  assert.equal(summary.content?.[0]?.text, 'child reply')
  await ctx.fiber.dispose()
})

test('the optional workflow tool runs a script and returns its result', async () => {
  const ctx = new Context()
  await ctx.plugin(EaCoreKernel, { llm: idleLlm })
  await ctx.plugin(WorkflowTools)
  const parent = await ctx.agents.create()
  const result = await ctx.tools.executeByName('workflow', {
    script: `return { value: args.value + 1 }`,
    name: 'add-one',
    description: 'add one',
    args: { value: 1 },
  }, {
    sessionId: parent.session.id,
    agentId: parent.id,
    callId: 'c',
    signal: new AbortController().signal,
  })
  const summary = JSON.parse(result.content[0]?.type === 'text' ? result.content[0].text : '{}') as {
    stopReason?: string
    value?: { value?: number }
    agentsStarted?: number
  }
  assert.equal(summary.stopReason, 'completed')
  assert.equal(summary.value?.value, 2)
  assert.equal(summary.agentsStarted, 0)
  await ctx.fiber.dispose()
})
