import { Service, type Context } from '@ejunz/cordis'
import type { DomainChanged } from '../bus.ts'

/** Storage interface for domain/table/key records. */
export interface DomainStore {
  get(domain: string, table: string, key: string): Promise<unknown>
  put(domain: string, table: string, key: string, value: unknown): Promise<void>
  delete(domain: string, table: string, key: string): Promise<boolean>
  entries(domain: string, table: string): Promise<Array<{ key: string; value: unknown }>>
  clear(domain: string, table?: string): Promise<void>
}

/** Default in-memory domain store. */
export class MemoryDomainStore implements DomainStore {
  private readonly tables = new Map<string, Map<string, unknown>>()

  private tableKey(domain: string, table: string): string {
    return `${domain}\0${table}`
  }

  async get(domain: string, table: string, key: string): Promise<unknown> {
    return this.tables.get(this.tableKey(domain, table))?.get(key)
  }

  async put(domain: string, table: string, key: string, value: unknown): Promise<void> {
    const tableKey = this.tableKey(domain, table)
    let records = this.tables.get(tableKey)
    if (records === undefined) {
      records = new Map<string, unknown>()
      this.tables.set(tableKey, records)
    }
    records.set(key, value)
  }

  async delete(domain: string, table: string, key: string): Promise<boolean> {
    const records = this.tables.get(this.tableKey(domain, table))
    if (records === undefined) return false
    return records.delete(key)
  }

  async entries(domain: string, table: string): Promise<Array<{ key: string; value: unknown }>> {
    const records = this.tables.get(this.tableKey(domain, table))
    if (records === undefined) return []
    return [...records.entries()].map(([key, value]) => ({ key, value }))
  }

  async clear(domain: string, table?: string): Promise<void> {
    if (table !== undefined) {
      this.tables.delete(this.tableKey(domain, table))
      return
    }
    const prefix = `${domain}\0`
    for (const key of [...this.tables.keys()]) {
      if (key.startsWith(prefix)) this.tables.delete(key)
    }
  }
}

export interface DomainConfig {
  /** Optional durable store; defaults to the in-memory implementation. */
  store?: DomainStore
}

/** Domain record service over an injectable store. */
export class DomainService extends Service {
  static inject = []

  private readonly store: DomainStore

  constructor(ctx: Context, config: DomainConfig = {}) {
    super(ctx, 'storageDomain')
    this.store = config.store ?? new MemoryDomainStore()
  }

  get(domain: string, table: string, key: string): Promise<unknown> {
    return this.store.get(domain, table, key)
  }

  /** Write one record and announce the committed change. */
  async put(domain: string, table: string, key: string, value: unknown): Promise<void> {
    await this.store.put(domain, table, key, value)
    const change: DomainChanged = { domain, table, key, operation: 'put', value }
    this.ctx.emit('domain/changed', change)
  }

  /** Remove one record. Emits only when a record was actually removed. */
  async delete(domain: string, table: string, key: string): Promise<boolean> {
    const removed = await this.store.delete(domain, table, key)
    if (!removed) return false
    const change: DomainChanged = { domain, table, key, operation: 'deleted' }
    this.ctx.emit('domain/changed', change)
    return true
  }

  entries(domain: string, table: string): Promise<Array<{ key: string; value: unknown }>> {
    return this.store.entries(domain, table)
  }

  clear(domain: string, table?: string): Promise<void> {
    return this.store.clear(domain, table)
  }
}

export default DomainService

declare module '@ejunz/cordis' {
  interface Context {
    storageDomain: DomainService
  }
}
