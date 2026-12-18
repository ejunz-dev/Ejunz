import assert from 'node:assert/strict'
import test from 'node:test'
import { Context } from '@ejunz/cordis'
import { EaCoreKernel } from '../src/index.ts'
import type { LlmProvider } from '../src/contracts/llm.ts'
import type { SubagentProviderHandler } from '../src/kernel/subagent.ts'

const idleLlm: LlmProvider = {
  async *stream() {
    yield { type: 'done', stopReason: 'end_turn' as const }
  },
}

test('workflow scripts emit lifecycle events and run child agents', async () => {
  const ctx = new Context()
  await ctx.plugin(EaCoreKernel, { llm: idleLlm })
  const provider: SubagentProviderHandler = {
    name: 'test',
    async start() {
      return {
        id: 'child-1',
        local: false,
        result: Promise.resolve({
          id: 'child-1',
          local: false,
          stopReason: 'end_turn',
          lastAssistantMessage: [{ type: 'text', text: 'child output' }],
        }),
      }
    },
  }
  ctx.subagents.register(provider)
  const parent = await ctx.agents.create()
  const events: string[] = []
  ctx.on('workflow/start', (info) => events.push(`start:${info.meta.name}`))
  ctx.on('workflow/phase', (_info, title) => events.push(`phase:${title}`))
  ctx.on('workflow/log', (_info, message) => events.push(`log:${message}`))
  ctx.on('workflow/agent-start', (_info, agent) => events.push(`agent-start:${agent.seq}:${agent.childId}`))
  ctx.on('workflow/agent-end', (_info, agent) => events.push(`agent-end:${agent.seq}:${agent.outcome}`))
  ctx.on('workflow/end', (_info, result) => events.push(`end:${result.stopReason}`))

  const run = ctx.workflowEngine.start({
    script: `
      log('begin')
      phase('analysis')
      const child = await agent('do the work', { label: 'worker' })
      return { answer: args.answer, child: child.lastAssistantMessage[0].text }
    `,
    meta: { name: 'test-flow', description: 'test workflow' },
    args: { answer: 42 },
    parent,
    subagentProvider: 'test',
  })
  const result = await run.result
  assert.equal(result.stopReason, 'completed')
  assert.deepEqual(result.value, { answer: 42, child: 'child output' })
  assert.equal(result.agentsStarted, 1)
  assert.deepEqual(events, [
    'start:test-flow',
    'log:begin',
    'phase:analysis',
    'agent-start:1:child-1',
    'agent-end:1:completed',
    'end:completed',
  ])
  await ctx.fiber.dispose()
})

test('workflow start rejects malformed scripts before emitting start', async () => {
  const ctx = new Context()
  await ctx.plugin(EaCoreKernel, { llm: idleLlm })
  const parent = await ctx.agents.create()
  let started = 0
  ctx.on('workflow/start', () => {
    started += 1
  })
  assert.throws(
    () => ctx.workflowEngine.start({
      script: 'const =',
      meta: { name: 'bad', description: 'bad script' },
      parent,
    }),
    /does not parse/,
  )
  assert.equal(started, 0)
  await ctx.fiber.dispose()
})

test('workflow cancel terminates the worker run as cancelled', async () => {
  const ctx = new Context()
  await ctx.plugin(EaCoreKernel, { llm: idleLlm })
  const parent = await ctx.agents.create()
  const run = ctx.workflowEngine.start({
    script: `await new Promise(resolve => setTimeout(resolve, 10000)); return 'late'`,
    meta: { name: 'slow', description: 'slow workflow' },
    parent,
  })
  run.cancel('stop now')
  const result = await run.result
  assert.equal(result.stopReason, 'cancelled')
  assert.match(result.error ?? '', /cancelled: stop now/)
  await ctx.fiber.dispose()
})

test('workflowMode in-process executes scripts in the VM realm', async () => {
  const ctx = new Context()
  await ctx.plugin(EaCoreKernel, { llm: idleLlm, workflowMode: 'in-process' })
  const parent = await ctx.agents.create()
  const run = ctx.workflowEngine.start({
    script: `return { value: args.value + 1 }`,
    meta: { name: 'inline', description: 'inline workflow' },
    args: { value: 1 },
    parent,
  })
  const result = await run.result
  assert.equal(result.stopReason, 'completed')
  assert.deepEqual(result.value, { value: 2 })
  await ctx.fiber.dispose()
})
