import { Service, type Context } from '@ejunz/cordis'
import { isDeepStrictEqual } from 'node:util'
import type { SettingsNamespace, SettingsUpdateSource } from '../bus.ts'

export interface SettingsSetResult {
  revision: number
  previous: unknown
}

export interface SettingsRemoveResult {
  revision: number
  previous: unknown
}

export interface SettingsStore {
  get(ns: SettingsNamespace): Promise<unknown>
  set(ns: SettingsNamespace, value: unknown): Promise<SettingsSetResult>
  remove(ns: SettingsNamespace): Promise<SettingsRemoveResult | undefined>
  revision(ns: SettingsNamespace): Promise<number>
  valuesMap(): Promise<Record<SettingsNamespace, unknown>>
}

/** Default in-memory settings store. */
export class MemorySettingsStore implements SettingsStore {
  private readonly values = new Map<string, unknown>()
  private readonly revisions = new Map<string, number>()

  async get(ns: SettingsNamespace): Promise<unknown> {
    return this.values.get(ns)
  }

  async set(ns: SettingsNamespace, value: unknown): Promise<SettingsSetResult> {
    const previous = this.values.get(ns)
    const revision = (this.revisions.get(ns) ?? 0) + 1
    this.revisions.set(ns, revision)
    this.values.set(ns, value)
    return { revision, previous }
  }

  async remove(ns: SettingsNamespace): Promise<SettingsRemoveResult | undefined> {
    if (!this.values.has(ns)) return undefined
    const previous = this.values.get(ns)
    this.values.delete(ns)
    const revision = (this.revisions.get(ns) ?? 0) + 1
    this.revisions.set(ns, revision)
    return { revision, previous }
  }

  async revision(ns: SettingsNamespace): Promise<number> {
    return this.revisions.get(ns) ?? 0
  }

  async valuesMap(): Promise<Record<SettingsNamespace, unknown>> {
    return Object.fromEntries(this.values)
  }
}

export interface SettingsConfig {
  /** Optional durable store; defaults to the in-memory implementation. */
  store?: SettingsStore
}

/** Settings registry over an injectable store. */
export class SettingsService extends Service {
  static inject = []

  private readonly store: SettingsStore

  constructor(ctx: Context, config: SettingsConfig = {}) {
    super(ctx, 'settings')
    this.store = config.store ?? new MemorySettingsStore()
  }

  get(ns: SettingsNamespace): Promise<unknown> {
    return this.store.get(ns)
  }

  /** Current documented revision for one namespace. */
  revision(ns: SettingsNamespace): Promise<number> {
    return this.store.revision(ns)
  }

  /**
   * Commit one namespace value. Document revision advances on every call;
   * `settings/updated` fires only when the resolved value actually changes.
   */
  async set(ns: SettingsNamespace, value: unknown, source: SettingsUpdateSource = 'update'): Promise<void> {
    const { revision, previous } = await this.store.set(ns, value)
    this.ctx.emit('settings/document-updated', ns, revision)
    if (isDeepStrictEqual(previous, value)) return
    this.ctx.emit('settings/updated', ns, value, previous, source)
  }

  /** Remove one namespace, reporting the removal as a resolved-value change when present. */
  async remove(ns: SettingsNamespace): Promise<void> {
    const result = await this.store.remove(ns)
    if (result === undefined) return
    this.ctx.emit('settings/document-updated', ns, result.revision)
    this.ctx.emit('settings/updated', ns, undefined, result.previous, 'update')
  }

  /** All resolved values, keyed by namespace. */
  valuesMap(): Promise<Record<SettingsNamespace, unknown>> {
    return this.store.valuesMap()
  }
}

export default SettingsService

declare module '@ejunz/cordis' {
  interface Context {
    settings: SettingsService
  }
}
