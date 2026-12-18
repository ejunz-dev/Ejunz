import { Service, type Context } from '@ejunz/cordis'
import type { GoalChanged, GoalView } from '../contracts/goal.ts'
import type { SessionEvent } from '../contracts/session.ts'
import type { Agent } from './agent.ts'
import type { SessionService } from './session.ts'
import { scopeTarget } from './scope.ts'

export interface CreateGoalInput {
  objective: string
  maxGoalRounds?: number
}

export interface GoalPatch {
  objective?: string
  maxGoalRounds?: number
}

function foldGoal(events: readonly SessionEvent[]): GoalView | undefined {
  let goal: GoalView | undefined
  for (const event of events) {
    if (event.type !== 'goal/change') continue
    goal = event.change.operation === 'clear' ? undefined : event.change.goal
  }
  return goal
}

function nowIso(): string {
  return new Date().toISOString()
}

/** Per-session goal state, durable through `goal/change` session events. */
export class GoalService extends Service {
  static inject = ['sessions']

  constructor(ctx: Context) {
    super(ctx, 'goals')
  }

  private get sessions(): SessionService {
    return this.ctx.get('sessions') as SessionService
  }

  /** Current goal folded from the live session log. */
  get(sessionId: string): GoalView | undefined {
    const session = this.sessions.get(sessionId)
    if (session === undefined) return undefined
    const goal = foldGoal(session.history)
    return goal === undefined ? undefined : { ...goal }
  }

  async create(agent: Agent, input: CreateGoalInput): Promise<GoalView> {
    if (foldGoal(agent.session.history) !== undefined) throw new Error('goal already exists for this session')
    if (typeof input.objective !== 'string' || input.objective.length === 0) {
      throw new Error('goal objective must be a non-empty string')
    }
    const now = Date.now()
    const goal: GoalView = {
      id: globalThis.crypto.randomUUID(),
      revision: 1,
      objective: input.objective,
      phase: 'active',
      maxGoalRounds: Math.max(1, Math.floor(input.maxGoalRounds ?? 5)),
      roundsStarted: 0,
      createdAt: now,
      updatedAt: now,
      activation: 'armed',
    }
    await this.commit(agent, goal, 'create')
    return { ...goal }
  }

  async edit(agent: Agent, patch: GoalPatch): Promise<GoalView> {
    const current = this.requireGoal(agent)
    const goal: GoalView = {
      ...current,
      ...(patch.objective === undefined ? {} : { objective: patch.objective }),
      ...(patch.maxGoalRounds === undefined ? {} : { maxGoalRounds: Math.max(1, Math.floor(patch.maxGoalRounds)) }),
      revision: current.revision + 1,
      updatedAt: Date.now(),
    }
    await this.commit(agent, goal, 'edit')
    return { ...goal }
  }

  pause(agent: Agent): Promise<GoalView> {
    return this.setPhase(agent, 'paused', 'pause')
  }

  resume(agent: Agent): Promise<GoalView> {
    return this.setPhase(agent, 'active', 'resume')
  }

  complete(agent: Agent): Promise<GoalView> {
    return this.setPhase(agent, 'complete', 'complete')
  }

  async block(agent: Agent, code: string, message: string): Promise<GoalView> {
    const current = this.requireGoal(agent)
    const goal: GoalView = {
      ...current,
      phase: 'blocked',
      blockedReason: { code, message },
      revision: current.revision + 1,
      updatedAt: Date.now(),
    }
    await this.commit(agent, goal, 'block')
    return { ...goal }
  }

  async clear(agent: Agent): Promise<boolean> {
    const current = foldGoal(agent.session.history)
    if (current === undefined) return false
    const change: GoalChanged = {
      operation: 'clear',
      ref: { id: current.id, revision: current.revision + 1 },
    }
    await agent.session.append({ type: 'goal/change', at: nowIso(), change })
    this.ctx.emit(scopeTarget(agent, agent), 'goal/changed', { agent, change })
    return true
  }

  private async setPhase(agent: Agent, phase: GoalView['phase'], operation: 'pause' | 'resume' | 'complete'): Promise<GoalView> {
    const current = this.requireGoal(agent)
    const goal: GoalView = {
      ...current,
      phase,
      ...(phase === 'blocked' ? {} : { blockedReason: undefined }),
      revision: current.revision + 1,
      updatedAt: Date.now(),
    }
    await this.commit(agent, goal, operation)
    return { ...goal }
  }

  private requireGoal(agent: Agent): GoalView {
    const goal = foldGoal(agent.session.history)
    if (goal === undefined) throw new Error('no goal exists for this session')
    return goal
  }

  private async commit(agent: Agent, goal: GoalView, operation: GoalChanged['operation']): Promise<void> {
    const change: GoalChanged = {
      operation,
      ref: { id: goal.id, revision: goal.revision },
      goal,
    }
    await agent.session.append({ type: 'goal/change', at: nowIso(), change })
    this.ctx.emit(scopeTarget(agent, agent), 'goal/changed', { agent, change })
  }
}

export default GoalService

declare module '@ejunz/cordis' {
  interface Context {
    goals: GoalService
  }
}
