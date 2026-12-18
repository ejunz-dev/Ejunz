import assert from 'node:assert/strict'
import test from 'node:test'
import { Context } from '@ejunz/cordis'
import { EaCoreKernel } from '../src/index.ts'
import type { LlmProvider } from '../src/contracts/llm.ts'
import {
  MemoryAttachmentStore,
  MemoryCredentialStore,
  MemoryDomainStore,
  MemorySettingsStore,
  MemorySpillStore,
  MemoryTelemetrySink,
} from '../src/index.ts'

const idleLlm: LlmProvider = {
  async *stream() {
    yield { type: 'done', stopReason: 'end_turn' as const }
  },
}

test('consumer-provided stores replace every memory default', async () => {
  const calls: string[] = []
  class AttachmentStore extends MemoryAttachmentStore {
    override async saveImage(input: Parameters<MemoryAttachmentStore['saveImage']>[0]) {
      calls.push('attachments')
      return await super.saveImage(input)
    }
  }
  class SpillStore extends MemorySpillStore {
    override async saveText(input: Parameters<MemorySpillStore['saveText']>[0]) {
      calls.push('spill')
      return await super.saveText(input)
    }
  }
  class SettingsStore extends MemorySettingsStore {
    override async set(ns: string, value: unknown) {
      calls.push('settings')
      return await super.set(ns, value)
    }
  }
  class CredentialStore extends MemoryCredentialStore {
    override async set(ref: string, value: string) {
      calls.push('credentials')
      return await super.set(ref, value)
    }
  }
  class DomainStore extends MemoryDomainStore {
    override async put(domain: string, table: string, key: string, value: unknown) {
      calls.push('domain')
      await super.put(domain, table, key, value)
    }
  }
  class TelemetrySink extends MemoryTelemetrySink {
    override record(record: Parameters<MemoryTelemetrySink['record']>[0]): void {
      calls.push('telemetry')
      super.record(record)
    }
  }

  const ctx = new Context()
  await ctx.plugin(EaCoreKernel, {
    llm: idleLlm,
    attachmentsStore: new AttachmentStore(),
    spillStore: new SpillStore(),
    settingsStore: new SettingsStore(),
    credentialStore: new CredentialStore(),
    domainStore: new DomainStore(),
    telemetrySink: new TelemetrySink(),
  })

  await ctx.attachments.saveImage({ data: new Uint8Array([1]), mediaType: 'image/png' })
  await ctx.spillStore.saveText({
    owner: { sessionId: 's' },
    source: { toolName: 'grep', callId: 'c', label: 'out' },
    suggestedName: 'out.txt',
    content: 'text',
  })
  await ctx.settings.set('ns', { value: 1 })
  await ctx.credentials.set('REF', 'secret')
  await ctx.storageDomain.put('domain', 'table', 'key', 'value')
  await ctx.sessionTelemetry.record({
    channel: 'ops',
    time: 1,
    severity: 'info',
    attributes: {},
    body: null,
  })

  assert.deepEqual(calls.sort(), ['attachments', 'credentials', 'domain', 'settings', 'spill', 'telemetry'])
  await ctx.fiber.dispose()
})
