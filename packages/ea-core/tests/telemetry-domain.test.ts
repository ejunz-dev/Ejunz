import assert from 'node:assert/strict'
import test from 'node:test'
import { Context } from '@ejunz/cordis'
import { EaCoreKernel } from '../src/index.ts'
import type { LlmProvider } from '../src/contracts/llm.ts'
import type { DomainChanged, SessionTelemetryRecord } from '../src/bus.ts'

const idleLlm: LlmProvider = {
  async *stream() {
    yield { type: 'done', stopReason: 'end_turn' as const }
  },
}

test('session telemetry runs the record waterfall and retains the transformed record', async () => {
  const ctx = new Context()
  await ctx.plugin(EaCoreKernel, { llm: idleLlm })
  ctx.on('session-telemetry/record', (record, next) => {
    const transformed = next()
    return {
      ...transformed,
      attributes: { ...transformed.attributes, redacted: 1 },
    }
  })
  const record: SessionTelemetryRecord = {
    channel: 'ops',
    time: 1,
    severity: 'info',
    attributes: { 'session.id': 's' },
    body: { secret: 'value' },
  }
  const transformed = await ctx.sessionTelemetry.record(record)
  assert.equal(transformed.attributes.redacted, 1)
  assert.equal(transformed.body, record.body)
  assert.equal((await ctx.sessionTelemetry.recent()).length, 1)
  assert.equal((await ctx.sessionTelemetry.recent(1))[0]?.attributes.redacted, 1)
  await ctx.sessionTelemetry.clear()
  assert.deepEqual(await ctx.sessionTelemetry.recent(), [])
  await ctx.fiber.dispose()
})

test('domain storage commits records and emits domain/changed', async () => {
  const ctx = new Context()
  await ctx.plugin(EaCoreKernel, { llm: idleLlm })
  const changes: DomainChanged[] = []
  ctx.on('domain/changed', (change) => changes.push(change))

  await ctx.storageDomain.put('settings', 'global', 'theme', 'dark')
  assert.equal(await ctx.storageDomain.get('settings', 'global', 'theme'), 'dark')
  assert.deepEqual(await ctx.storageDomain.entries('settings', 'global'), [{ key: 'theme', value: 'dark' }])
  assert.equal(await ctx.storageDomain.delete('settings', 'global', 'theme'), true)
  assert.equal(await ctx.storageDomain.delete('settings', 'global', 'theme'), false)
  assert.equal(await ctx.storageDomain.get('settings', 'global', 'theme'), undefined)
  assert.deepEqual(changes.map((change) => change.operation), ['put', 'deleted'])
  await ctx.fiber.dispose()
})
