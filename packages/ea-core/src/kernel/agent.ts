import { Service, type Context } from '@ejunz/cordis'
import type { Session } from './session.ts'
import type { SessionService } from './session.ts'
import type { AgentStatus, UserMessage } from '../bus.ts'
import { AgentInbox } from './inbox.ts'
import { createScope, scopeTarget, type Scope } from './scope.ts'

/** A live agent: identity plus its session and optional per-agent prompt. */
export interface Agent {
  id: string
  name?: string
  session: Session
  systemPrompt?: string
  /** Optional provider route selected for this agent's requests. */
  provider?: string
  /** Optional model selected for this agent's requests. */
  model?: string
  /** Agent-scoped context: registrations made through it are agent-local and unwind on disposal. */
  ctx: Context
  /** Current execution state mirrored on every `agent/status` transition. */
  status: AgentStatus
  /** Pending-message queues for this agent. */
  inbox: AgentInbox
  /** Queue an ordinary follow-up for the next turn. */
  followup(message: UserMessage): void
  /** Queue steering for the nearest next-step boundary. */
  steer(message: UserMessage): void
  /** Queue model-facing context for the next step. */
  inject(message: UserMessage): void
}

export interface CreateAgentOptions {
  /** Stable agent id; a random id is generated when omitted. */
  id?: string
  name?: string
  systemPrompt?: string
  provider?: string
  model?: string
  /** Join or open an existing session; a new one is created when omitted. */
  sessionId?: string
}

/** Agent registry keyed by agent id. */
export class AgentService extends Service {
  static inject = ['sessions']

  private readonly agents = new Map<string, Agent>()
  private readonly scopes = new Map<string, Scope>()

  constructor(ctx: Context) {
    super(ctx, 'agents')
  }

  private get sessions(): SessionService {
    return this.ctx.get('sessions') as SessionService
  }

  async create(options: CreateAgentOptions = {}): Promise<Agent> {
    if (options.id !== undefined && this.agents.has(options.id)) {
      throw new Error(`agent "${options.id}" already exists`)
    }
    const session = options.sessionId === undefined
      ? await this.sessions.create()
      : await this.sessions.open(options.sessionId)
    const draft: Omit<Agent, 'ctx' | 'status' | 'inbox' | 'followup' | 'steer' | 'inject'> = {
      id: options.id ?? globalThis.crypto.randomUUID(),
      session,
      ...(options.name === undefined ? {} : { name: options.name }),
      ...(options.systemPrompt === undefined ? {} : { systemPrompt: options.systemPrompt }),
      ...(options.provider === undefined ? {} : { provider: options.provider }),
      ...(options.model === undefined ? {} : { model: options.model }),
    }
    let agent!: Agent
    const inbox = new AgentInbox({
      inserted: (message) => {
        this.ctx.emit(scopeTarget(agent, agent), 'agent/inbox/inserted', { agent, message })
      },
      claimed: (message, turn) => {
        this.ctx.emit(scopeTarget(agent, agent), 'agent/inbox/claimed', { agent, message, turn })
      },
      discarded: (message) => {
        this.ctx.emit(scopeTarget(agent, agent), 'agent/inbox/discarded', { agent, message })
      },
    })
    const scope = createScope(this.ctx, draft)
    agent = Object.assign(draft, {
      ctx: scope.ctx,
      status: 'idle' as const,
      inbox,
      followup: (message: UserMessage) => inbox.insert('next-turn', message),
      steer: (message: UserMessage) => inbox.insert('next-step', message),
      inject: (message: UserMessage) => inbox.insert('next-step', message),
    })
    this.agents.set(agent.id, agent)
    this.scopes.set(agent.id, scope)
    this.ctx.emit(scopeTarget(agent, agent), 'agent/created', agent)
    this.ctx.emit(scopeTarget(agent, agent), 'agent/session-start', {
      agent,
      source: options.sessionId === undefined ? 'startup' : 'resume',
    })
    return agent
  }

  get(id: string): Agent | undefined {
    return this.agents.get(id)
  }

  list(): readonly Agent[] {
    return [...this.agents.values()]
  }

  remove(id: string): boolean {
    const agent = this.agents.get(id)
    const removed = this.agents.delete(id)
    if (removed && agent !== undefined) {
      this.ctx.emit(scopeTarget(agent, agent), 'agent/disposed', agent)
      const scope = this.scopes.get(id)
      this.scopes.delete(id)
      void scope?.dispose()
    }
    return removed
  }
}

export default AgentService


declare module '@ejunz/cordis' {
  interface Context {
    agents: AgentService
  }
}
