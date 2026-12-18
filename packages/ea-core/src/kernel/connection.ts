import { Service, type Context } from '@ejunz/cordis'

/** Connection-generation service for client runtimes that need cache invalidation. */
export class ConnectionService extends Service {
  static inject = []

  private currentGeneration = 0

  constructor(ctx: Context) {
    super(ctx, 'connections')
  }

  get generation(): number {
    return this.currentGeneration
  }

  /** Mark a new connection generation and notify all listeners. */
  reset(): number {
    this.currentGeneration += 1
    this.ctx.emit('connection/reset')
    return this.currentGeneration
  }
}

export default ConnectionService

declare module '@ejunz/cordis' {
  interface Context {
    connections: ConnectionService
  }
}
