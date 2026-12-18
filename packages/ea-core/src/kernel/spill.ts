import { Service, type Context } from '@ejunz/cordis'

export interface SpillOwner {
  sessionId: string
}

export interface SpillSource {
  toolName: string
  callId: string
  label: string
}

export interface SaveTextSpill {
  owner: SpillOwner
  source: SpillSource
  suggestedName: string
  content: string
}

export interface SpillRef {
  locator: string
  bytes: number
  retrievalHint: string
}

export interface SpillRecord {
  ref: SpillRef
  owner: SpillOwner
  source: SpillSource
  suggestedName: string
  content: string
}

export interface SpillStore {
  saveText(input: SaveTextSpill): Promise<SpillRef>
  read(locator: string): Promise<string | undefined>
  get(locator: string): Promise<SpillRecord | undefined>
  list(sessionId?: string): Promise<SpillRecord[]>
  delete(locator: string): Promise<boolean>
}

/** Default in-memory text spill store. */
export class MemorySpillStore implements SpillStore {
  private readonly records = new Map<string, SpillRecord>()

  async saveText(input: SaveTextSpill): Promise<SpillRef> {
    const locator = globalThis.crypto.randomUUID()
    const bytes = Buffer.byteLength(input.content, 'utf8')
    const ref: SpillRef = {
      locator,
      bytes,
      retrievalHint: `spill://${locator}`,
    }
    this.records.set(locator, {
      ref: { ...ref },
      owner: { ...input.owner },
      source: { ...input.source },
      suggestedName: input.suggestedName,
      content: input.content,
    })
    return { ...ref }
  }

  async read(locator: string): Promise<string | undefined> {
    return this.records.get(locator)?.content
  }

  async get(locator: string): Promise<SpillRecord | undefined> {
    const record = this.records.get(locator)
    if (record === undefined) return undefined
    return this.copy(record)
  }

  async list(sessionId?: string): Promise<SpillRecord[]> {
    return [...this.records.values()]
      .filter((record) => sessionId === undefined || record.owner.sessionId === sessionId)
      .map((record) => this.copy(record))
  }

  async delete(locator: string): Promise<boolean> {
    return this.records.delete(locator)
  }

  private copy(record: SpillRecord): SpillRecord {
    return {
      ref: { ...record.ref },
      owner: { ...record.owner },
      source: { ...record.source },
      suggestedName: record.suggestedName,
      content: record.content,
    }
  }
}

export interface SpillConfig {
  /** Optional durable store; defaults to the in-memory implementation. */
  store?: SpillStore
}

/** Text spill service over an injectable store. */
export class SpillService extends Service {
  static inject = []

  private readonly store: SpillStore

  constructor(ctx: Context, config: SpillConfig = {}) {
    super(ctx, 'spillStore')
    this.store = config.store ?? new MemorySpillStore()
  }

  async saveText(input: SaveTextSpill): Promise<SpillRef> {
    if (typeof input.content !== 'string') throw new Error('spill content must be a string')
    return await this.store.saveText(input)
  }

  read(locator: string): Promise<string | undefined> {
    return this.store.read(locator)
  }

  get(locator: string): Promise<SpillRecord | undefined> {
    return this.store.get(locator)
  }

  list(sessionId?: string): Promise<SpillRecord[]> {
    return this.store.list(sessionId)
  }

  delete(locator: string): Promise<boolean> {
    return this.store.delete(locator)
  }
}

export default SpillService

declare module '@ejunz/cordis' {
  interface Context {
    spillStore: SpillService
  }
}
