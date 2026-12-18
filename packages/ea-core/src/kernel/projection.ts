import { Service, type Context } from '@ejunz/cordis'
import type { SessionProjection } from '../contracts/session.ts'
import type { Session } from './session.ts'

/** Registry for event-derived session projections. */
export class SessionProjectionService extends Service {
  static inject = []

  private readonly projections = new Map<string, SessionProjection<unknown>>()

  constructor(ctx: Context) {
    super(ctx, 'sessionProjections')
  }

  /** Register one named projection. Returns its disposer. */
  register<T>(projection: SessionProjection<T>): () => void {
    if (this.projections.has(projection.name)) {
      throw new Error(`session projection "${projection.name}" is already registered`)
    }
    return this.ctx.effect(() => {
      const stored = projection as SessionProjection<unknown>
      this.projections.set(projection.name, stored)
      return () => {
        if (this.projections.get(projection.name) === stored) this.projections.delete(projection.name)
      }
    }, `sessionProjections.register(${projection.name})`)
  }

  /** Names of the currently registered projections. */
  names(): string[] {
    return [...this.projections.keys()]
  }

  /** Fold one projection over the session's current log. */
  snapshot<T>(session: Session, name: string): T {
    const projection = this.projections.get(name)
    if (projection === undefined) throw new Error(`unknown session projection "${name}"`)
    let state = projection.initial()
    for (const event of session.history) state = projection.apply(state, event)
    return state as T
  }

  /** Fold every registered projection once. */
  snapshotAll(session: Session): Record<string, unknown> {
    const result: Record<string, unknown> = {}
    for (const [name, projection] of this.projections) {
      let state = projection.initial()
      for (const event of session.history) state = projection.apply(state, event)
      result[name] = state
    }
    return result
  }
}

export default SessionProjectionService

declare module '@ejunz/cordis' {
  interface Context {
    sessionProjections: SessionProjectionService
  }
}
