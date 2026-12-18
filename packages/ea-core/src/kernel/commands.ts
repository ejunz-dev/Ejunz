import { Service, type Context } from '@ejunz/cordis'

/** One registered human command descriptor. */
export interface CommandDescriptor {
  name: string
  description?: string
  [key: string]: unknown
}

/** In-memory command registry. */
export class CommandsService extends Service {
  static inject = []

  private readonly commands = new Map<string, CommandDescriptor>()

  constructor(ctx: Context) {
    super(ctx, 'commands')
  }

  /** Register one command. Returns its disposer. */
  register(command: CommandDescriptor): () => void {
    if (typeof command.name !== 'string' || command.name.length === 0) {
      throw new Error('command name must be a non-empty string')
    }
    if (this.commands.has(command.name)) {
      throw new Error(`command "${command.name}" is already registered`)
    }
    return this.ctx.effect(() => {
      this.commands.set(command.name, command)
      this.ctx.emit('commands/change')
      return () => {
        if (this.commands.get(command.name) === command) {
          this.commands.delete(command.name)
          this.ctx.emit('commands/change')
        }
      }
    }, `commands.register(${command.name})`)
  }

  get(name: string): CommandDescriptor | undefined {
    return this.commands.get(name)
  }

  list(): CommandDescriptor[] {
    return [...this.commands.values()]
  }
}

export default CommandsService

declare module '@ejunz/cordis' {
  interface Context {
    commands: CommandsService
  }
}
