import { Service, type Context } from '@ejunz/cordis'
import type { CredentialRef } from '../bus.ts'

export interface CredentialStore {
  get(ref: CredentialRef): Promise<string | undefined>
  /** Commit one value; returns whether it changed. */
  set(ref: CredentialRef, value: string): Promise<boolean>
  /** Remove one value; returns whether it existed. */
  unset(ref: CredentialRef): Promise<boolean>
  refs(): Promise<CredentialRef[]>
}

/** Default in-memory credential store. */
export class MemoryCredentialStore implements CredentialStore {
  private readonly values = new Map<string, string>()

  async get(ref: CredentialRef): Promise<string | undefined> {
    return this.values.get(ref)
  }

  async set(ref: CredentialRef, value: string): Promise<boolean> {
    if (this.values.get(ref) === value) return false
    this.values.set(ref, value)
    return true
  }

  async unset(ref: CredentialRef): Promise<boolean> {
    return this.values.delete(ref)
  }

  async refs(): Promise<CredentialRef[]> {
    return [...this.values.keys()]
  }
}

export interface CredentialsConfig {
  /** Optional durable store; defaults to the in-memory implementation. */
  store?: CredentialStore
}

/** Credential reference service over an injectable store. */
export class CredentialsService extends Service {
  static inject = []

  private readonly store: CredentialStore

  constructor(ctx: Context, config: CredentialsConfig = {}) {
    super(ctx, 'credentials')
    this.store = config.store ?? new MemoryCredentialStore()
  }

  get(ref: CredentialRef): Promise<string | undefined> {
    return this.store.get(ref)
  }

  async has(ref: CredentialRef): Promise<boolean> {
    return (await this.store.get(ref)) !== undefined
  }

  /** Store or replace one credential reference. */
  async set(ref: CredentialRef, value: string): Promise<void> {
    if (await this.store.set(ref, value)) this.ctx.emit('credentials/updated', ref)
  }

  /** Remove one credential reference. */
  async unset(ref: CredentialRef): Promise<boolean> {
    const removed = await this.store.unset(ref)
    if (removed) this.ctx.emit('credentials/updated', ref)
    return removed
  }

  refs(): Promise<CredentialRef[]> {
    return this.store.refs()
  }
}

export default CredentialsService

declare module '@ejunz/cordis' {
  interface Context {
    credentials: CredentialsService
  }
}
