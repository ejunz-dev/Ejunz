import { Service, type Context } from '@ejunz/cordis'
import type { SessionEvent } from '../contracts/session.ts'
import type { SessionService } from './session.ts'

/** One session identity visible to query consumers. */
export interface SessionSummary {
  id: string
  live: boolean
  eventCount: number
}

export interface SessionHistoryOptions {
  offset?: number
  limit?: number
}

export interface SessionHistoryPage {
  events: SessionEvent[]
  total: number
  offset: number
  limit: number
}

/** Query service over live sessions and durable session ids. */
export class SessionQueryService extends Service {
  static inject = ['sessions']

  constructor(ctx: Context) {
    super(ctx, 'sessionQuery')
  }

  private get sessions(): SessionService {
    return this.ctx.get('sessions') as SessionService
  }

  /** Summaries of live sessions. */
  live(): SessionSummary[] {
    return this.sessions.list().map((session) => ({
      id: session.id,
      live: true,
      eventCount: session.history.length,
    }))
  }

  /** Durable session ids exposed by the configured store. */
  async stored(): Promise<string[]> {
    return await this.sessions.storedIds()
  }

  /** Live and durable session summaries, ordered by id. */
  async list(): Promise<SessionSummary[]> {
    const summaries = new Map<string, SessionSummary>()
    for (const summary of this.live()) summaries.set(summary.id, summary)
    for (const id of await this.stored()) {
      if (summaries.has(id)) continue
      summaries.set(id, { id, live: false, eventCount: (await this.sessions.load(id)).length })
    }
    return [...summaries.values()].sort((left, right) => left.id.localeCompare(right.id))
  }

  /** Paginated event history for one live or stored session. */
  async history(id: string, options: SessionHistoryOptions = {}): Promise<SessionHistoryPage> {
    const events = await this.sessions.load(id)
    const total = events.length
    const offset = Math.max(0, Math.floor(options.offset ?? 0))
    const limit = Math.max(0, Math.floor(options.limit ?? total))
    return {
      events: events.slice(offset, offset + limit),
      total,
      offset,
      limit,
    }
  }
}

export default SessionQueryService

declare module '@ejunz/cordis' {
  interface Context {
    sessionQuery: SessionQueryService
  }
}
