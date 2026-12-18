import { Service, type Context } from '@ejunz/cordis'
import type { ContentBlock } from '../contracts/tool.ts'
import type { TurnEndReason } from '../contracts/session.ts'
import type { SubagentProvider, SubagentRunInfo } from '../bus.ts'
import type { Agent } from './agent.ts'
import type { AgentService } from './agent.ts'
import type { AgentLoop } from './agent-loop.ts'

export interface SubagentStartRequest {
  input: string | ContentBlock[]
  provider?: string
  name?: string
  systemPrompt?: string
  parent?: Agent
  signal?: AbortSignal
  /** Observes the published child identity before the run awaits settlement. */
  onStarted?: (info: SubagentRunInfo) => void
}

export interface SubagentRunResult {
  id: string
  local: boolean
  stopReason: TurnEndReason | 'error'
  lastAssistantMessage?: ContentBlock[]
}

export interface SubagentHandle {
  id: string
  local: boolean
  result: Promise<SubagentRunResult>
}

/** Provider contract consumed by the subagent service. */
export interface SubagentProviderHandler {
  readonly name: string
  start(request: SubagentStartRequest): Promise<SubagentHandle>
}

export interface SubagentRunOutcome extends SubagentRunResult {
  runId: string
  provider: string
}

class InProcessSubagentProvider implements SubagentProviderHandler {
  readonly name = 'in-process'
  private readonly ctx: Context

  constructor(ctx: Context) {
    this.ctx = ctx
  }

  async start(request: SubagentStartRequest): Promise<SubagentHandle> {
    const agents = this.ctx.get('agents') as AgentService
    const agentLoop = this.ctx.get('agentLoop') as AgentLoop
    const agent = await agents.create({
      ...(request.name === undefined ? {} : { name: request.name }),
      ...(request.systemPrompt === undefined ? {} : { systemPrompt: request.systemPrompt }),
    })
    const result = (async (): Promise<SubagentRunResult> => {
      let text = ''
      let stopReason: TurnEndReason | 'error' = 'end_turn'
      for await (const event of agentLoop.run(agent, request.input, request.signal)) {
        if (event.type === 'text/delta') text += event.text
        else if (event.type === 'turn/end') stopReason = event.stopReason
        else if (event.type === 'error') stopReason = 'error'
      }
      return {
        id: agent.id,
        local: true,
        stopReason,
        ...(text.length === 0 ? {} : { lastAssistantMessage: [{ type: 'text' as const, text }] }),
      }
    })()
    return { id: agent.id, local: true, result }
  }
}

/** Subagent provider registry and run lifecycle service. */
export class SubagentService extends Service {
  static inject = ['agents', 'agentLoop']

  private readonly providers = new Map<string, SubagentProviderHandler>()

  constructor(ctx: Context) {
    super(ctx, 'subagents')
    this.providers.set('in-process', new InProcessSubagentProvider(ctx))
  }

  /** Register one provider. Returns its disposer. */
  register(provider: SubagentProviderHandler): () => void {
    if (typeof provider.name !== 'string' || provider.name.length === 0) {
      throw new Error('subagent provider name must be a non-empty string')
    }
    if (this.providers.has(provider.name)) {
      throw new Error(`subagent provider "${provider.name}" is already registered`)
    }
    return this.ctx.effect(() => {
      this.providers.set(provider.name, provider)
      this.ctx.emit('subagent/provider-added', provider)
      return () => {
        if (this.providers.get(provider.name) === provider) {
          this.providers.delete(provider.name)
          this.ctx.emit('subagent/provider-removed', provider.name)
        }
      }
    }, `subagents.register(${provider.name})`)
  }

  /** Registered provider descriptors. */
  list(): SubagentProvider[] {
    return [...this.providers.values()]
  }

  /** Start one child run, publish its lifecycle, and await its result. */
  async run(request: SubagentStartRequest): Promise<SubagentRunOutcome> {
    const name = request.provider ?? 'in-process'
    const provider = this.providers.get(name)
    if (provider === undefined) throw new Error(`unknown subagent provider "${name}"`)
    const handle = await provider.start(request)
    const info: SubagentRunInfo = {
      runId: globalThis.crypto.randomUUID(),
      provider: provider.name,
      id: handle.id,
      local: handle.local,
    }
    this.ctx.emit('subagent/start', info)
    request.onStarted?.(info)
    try {
      const result = await handle.result
      this.ctx.emit('subagent/end', {
        ...info,
        stopReason: result.stopReason,
        ...(result.lastAssistantMessage === undefined ? {} : { lastAssistantMessage: result.lastAssistantMessage }),
      })
      return { ...result, runId: info.runId, provider: provider.name }
    } catch (error) {
      this.ctx.emit('subagent/end', { ...info, stopReason: 'error' })
      throw error
    }
  }
}

export default SubagentService

declare module '@ejunz/cordis' {
  interface Context {
    subagents: SubagentService
  }
}
