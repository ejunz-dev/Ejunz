import { Service, type Context } from '@ejunz/cordis'
import type { LlmMessage } from '../contracts/llm.ts'
import type { SessionEvent, SessionStore } from '../contracts/session.ts'
import type {} from '../bus.ts'
import { scopeOf, scopeTarget } from './scope.ts'

/** In-memory session store, used when the consumer supplies no durable store. */
export class MemorySessionStore implements SessionStore {
  private readonly events = new Map<string, SessionEvent[]>()

  async load(sessionId: string): Promise<SessionEvent[]> {
    return [...(this.events.get(sessionId) ?? [])]
  }

  async append(sessionId: string, event: SessionEvent): Promise<void> {
    const list = this.events.get(sessionId) ?? []
    list.push(event)
    this.events.set(sessionId, list)
  }

  async delete(sessionId: string): Promise<void> {
    this.events.delete(sessionId)
  }
}

/** One append-only conversation log. */
export class Session {
  readonly id: string
  private readonly store?: SessionStore
  private readonly events: SessionEvent[]
  private readonly onEvent?: (session: Session, event: SessionEvent) => void
  private readonly onFlush?: (session: Session) => Promise<void> | void

  constructor(
    id: string,
    store?: SessionStore,
    initial: readonly SessionEvent[] = [],
    onEvent?: (session: Session, event: SessionEvent) => void,
    onFlush?: (session: Session) => Promise<void> | void,
  ) {
    this.id = id
    this.store = store
    this.events = [...initial]
    this.onEvent = onEvent
    this.onFlush = onFlush
  }

  get history(): readonly SessionEvent[] {
    return this.events
  }

  async append(event: SessionEvent): Promise<void> {
    if (this.store !== undefined) await this.store.append(this.id, event)
    this.events.push(event)
    this.onEvent?.(this, event)
  }

  /** Flush buffered durability and notify `session/flush` listeners. */
  async flush(): Promise<void> {
    if (this.store?.flush !== undefined) await this.store.flush()
    await this.onFlush?.(this)
  }

  /** Project the durable event log into model messages. */
  toLlmMessages(): LlmMessage[] {
    const messages: LlmMessage[] = []
    for (const event of this.events) {
      switch (event.type) {
        case 'user/message':
          messages.push({ role: 'user', content: event.content, ...(event.source === undefined ? {} : { source: event.source }) })
          break
        case 'assistant/message':
          messages.push({
            role: 'assistant',
            content: event.content,
            ...(event.toolCalls !== undefined && event.toolCalls.length > 0
              ? { toolCalls: event.toolCalls }
              : {}),
          })
          break
        case 'tool/result':
          messages.push({
            role: 'tool',
            toolCallId: event.callId,
            name: event.name,
            content: event.content,
            ...(event.isError === true ? { isError: true } : {}),
          })
          break
        case 'tool/call':
          // Tool calls are carried by the assistant message that requested them.
          break
        case 'turn/start':
        case 'step/start':
        case 'step/end':
        case 'turn/end':
        case 'goal/change':
        case 'system/message':
        case 'request/header':
          break
      }
    }
    return messages
  }
}

/** Session registry over an optional durable store. */
export interface SessionServiceConfig {
  store?: SessionStore
}

export class SessionService extends Service {
  static inject = []

  private readonly sessions = new Map<string, Session>()
  private readonly store?: SessionStore

  constructor(ctx: Context, config: SessionServiceConfig = {}) {
    super(ctx, 'sessions')
    this.store = config.store
  }

  private newId(): string {
    return globalThis.crypto.randomUUID()
  }

  private session(id: string, initial: readonly SessionEvent[] = []): Session {
    return new Session(id, this.store, initial, (session, event) => {
      this.ctx.emit(scopeTarget(session, scopeOf(this.ctx)), 'session/event', session, event)
    }, (session) => this.ctx.parallel(scopeTarget(session, scopeOf(this.ctx)), 'session/flush', session))
  }

  async create(id?: string): Promise<Session> {
    const sessionId = id ?? this.newId()
    if (this.sessions.has(sessionId)) {
      throw new Error(`session "${sessionId}" already exists`)
    }
    const session = this.session(sessionId)
    this.sessions.set(sessionId, session)
    this.ctx.emit(scopeTarget(session, scopeOf(this.ctx)), 'session/created', session)
    return session
  }

  /** Open an existing session from the store, or create it when it is unknown. */
  async open(id: string): Promise<Session> {
    const existing = this.sessions.get(id)
    if (existing !== undefined) return existing
    const initial = this.store === undefined ? [] : await this.store.load(id)
    const session = this.session(id, initial)
    this.sessions.set(id, session)
    this.ctx.emit(scopeTarget(session, scopeOf(this.ctx)), 'session/created', session)
    return session
  }

  get(id: string): Session | undefined {
    return this.sessions.get(id)
  }

  list(): readonly Session[] {
    return [...this.sessions.values()]
  }

  /** Load one session's history from memory or the durable store without opening it. */
  async load(id: string): Promise<SessionEvent[]> {
    const live = this.sessions.get(id)
    if (live !== undefined) return [...live.history]
    if (this.store === undefined) return []
    return await this.store.load(id)
  }

  /** Durable session ids when the store supports listing. */
  async storedIds(): Promise<string[]> {
    return this.store?.list === undefined ? [] : await this.store.list()
  }

  /** Flush one live session's durable state and run `session/flush` listeners. */
  async flush(id: string): Promise<void> {
    const session = this.sessions.get(id)
    if (session === undefined) throw new Error(`session "${id}" does not exist`)
    await session.flush()
  }

  async remove(id: string): Promise<void> {
    const session = this.sessions.get(id)
    this.sessions.delete(id)
    if (this.store?.delete !== undefined) await this.store.delete(id)
    if (session !== undefined) this.ctx.emit(scopeTarget(session, scopeOf(this.ctx)), 'session/disposed', session)
  }
}

export default SessionService


declare module '@ejunz/cordis' {
  interface Context {
    sessions: SessionService
  }
}
