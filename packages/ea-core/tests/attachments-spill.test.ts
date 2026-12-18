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

test('attachments store image payloads and enforce the configured limit', async () => {
  const ctx = new Context()
  await ctx.plugin(EaCoreKernel, { llm: idleLlm })
  const ref = await ctx.attachments.saveImage({
    data: new Uint8Array([1, 2, 3]),
    mediaType: 'image/png',
    name: 'pixel.png',
  })
  assert.equal(ref.bytes, 3)
  assert.equal(ref.name, 'pixel.png')
  const stored = await ctx.attachments.get(ref.id)
  assert.deepEqual([...(stored?.data ?? [])], [1, 2, 3])
  assert.equal((await ctx.attachments.list()).length, 1)
  assert.equal(await ctx.attachments.delete(ref.id), true)
  assert.equal(await ctx.attachments.get(ref.id), undefined)
  await ctx.fiber.dispose()
})

test('spill store retains text artifacts by session', async () => {
  const ctx = new Context()
  await ctx.plugin(EaCoreKernel, { llm: idleLlm })
  const ref = await ctx.spillStore.saveText({
    owner: { sessionId: 's1' },
    source: { toolName: 'grep', callId: 'call-1', label: 'result' },
    suggestedName: 'result.txt',
    content: 'large output',
  })
  assert.equal(ref.bytes, 12)
  assert.equal(ref.retrievalHint, `spill://${ref.locator}`)
  assert.equal(await ctx.spillStore.read(ref.locator), 'large output')
  assert.equal((await ctx.spillStore.list('s1')).length, 1)
  assert.equal((await ctx.spillStore.list('s2')).length, 0)
  assert.equal(await ctx.spillStore.delete(ref.locator), true)
  assert.equal(await ctx.spillStore.read(ref.locator), undefined)
  await ctx.fiber.dispose()
})

test('connection reset advances the generation and emits connection/reset', async () => {
  const ctx = new Context()
  await ctx.plugin(EaCoreKernel, { llm: idleLlm })
  let resets = 0
  ctx.on('connection/reset', () => {
    resets += 1
  })
  assert.equal(ctx.connections.generation, 0)
  assert.equal(ctx.connections.reset(), 1)
  assert.equal(ctx.connections.reset(), 2)
  assert.equal(resets, 2)
  await ctx.fiber.dispose()
})
