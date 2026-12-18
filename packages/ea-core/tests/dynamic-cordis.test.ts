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

test('dynamic Cordis requests and package lifecycle emit host events', async () => {
  const ctx = new Context()
  await ctx.plugin(EaCoreKernel, { llm: idleLlm })
  const events: string[] = []
  ctx.on('@ejunz/cordis/request-run', (request) => events.push(`run:${request.requestId}`))
  ctx.on('@ejunz/cordis/request-run-resolved', (resolved) => events.push(`resolved:${resolved.requestId}:${resolved.outcome}`))
  ctx.on('@ejunz/cordis/dynamic-package', (pkg) => events.push(`package:${pkg.name}`))
  ctx.on('@ejunz/cordis/dynamic-retract', (pkg) => events.push(`retract:${pkg.pluginRunId}`))

  const request = {
    requestId: 'request-1',
    agentId: 'agent-1',
    pluginId: 'plugin-1',
    packageId: 'package-1',
    mode: 'run' as const,
    name: 'demo',
    purpose: 'test',
    requiresApproval: false,
  }
  ctx.dynamicCordisRunner.requestRun(request)
  assert.equal(ctx.dynamicCordisRunner.pendingRuns().length, 1)
  assert.throws(() => ctx.dynamicCordisRunner.requestRun(request), /already pending/)
  assert.equal(ctx.dynamicCordisRunner.resolveRun({ requestId: 'request-1', outcome: 'completed' }), true)
  assert.equal(ctx.dynamicCordisRunner.pendingRuns().length, 0)

  const pkg = {
    pluginId: 'plugin-1',
    packageId: 'package-1',
    pluginRunId: 'run-1',
    name: 'demo',
  }
  ctx.dynamicCordisRunner.publishPackage(pkg)
  assert.equal(ctx.dynamicCordisRunner.listPackages().length, 1)
  assert.equal(ctx.dynamicCordisRunner.retractPackage({
    pluginId: 'plugin-1',
    packageId: 'package-1',
    pluginRunId: 'run-1',
  }), true)
  assert.deepEqual(events, [
    'run:request-1',
    'resolved:request-1:completed',
    'package:demo',
    'retract:run-1',
  ])
  await ctx.fiber.dispose()
})

test('Cordis inspect queries emit request and resolved events', async () => {
  const ctx = new Context()
  await ctx.plugin(EaCoreKernel, { llm: idleLlm })
  const events: string[] = []
  ctx.on('@ejunz/cordis/inspect-query', (request) => events.push(`query:${request.method}`))
  ctx.on('@ejunz/cordis/inspect-query-resolved', (resolved) => events.push(`resolved:${resolved.requestId}`))

  ctx.cordisInspect.requestInspect({
    requestId: 'query-1',
    agentId: 'agent-1',
    provider: 'test',
    method: 'list',
  })
  assert.equal(ctx.cordisInspect.pendingQueries().length, 1)
  assert.throws(() => ctx.cordisInspect.requestInspect({
    requestId: 'query-1',
    agentId: 'agent-1',
    provider: 'test',
    method: 'list',
  }), /already pending/)
  assert.equal(ctx.cordisInspect.resolveInspect({ requestId: 'query-1' }), true)
  assert.deepEqual(events, ['query:list', 'resolved:query-1'])
  await ctx.fiber.dispose()
})
