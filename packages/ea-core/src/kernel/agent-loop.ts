import { Service, type Context } from '@ejunz/cordis'
import type { ContextSnapshotSection, LlmRequest, LlmStopReason, LlmToolCall } from '../contracts/llm.ts'
import type { TurnEndReason } from '../contracts/session.ts'
import type { KernelEvent } from '../contracts/events.ts'
import type { ContentBlock, ToolCallContext, ToolResult } from '../contracts/tool.ts'
import type { LlmFailure, UserMessage } from '../bus.ts'
import type { Agent, AgentService } from './agent.ts'
import type { LlmService } from './llm.ts'
import { renderContextSections, renderPrompt, type SystemPromptService } from './system-prompt.ts'
import { projectRuntimeContext } from './runtime-context.ts'
import type { ToolRegistry } from './tools.ts'
import { toLlmToolSpec } from './tools.ts'
import { scopeTarget } from './scope.ts'

export interface AgentLoopConfig {
  maxSteps?: number
  /** Maximum in-flight tool calls when every call in a batch is concurrency-safe. */
  toolConcurrency?: number
  /** Declarative agents created when the loop service initializes. */
  agents?: readonly ConfiguredAgent[]
}

/** One declarative agent entry owned by the agent-loop startup. */
export interface ConfiguredAgent {
  id: string
  name?: string
  sessionId?: string
  resumeSessionId?: string
  systemPrompt?: string
  provider?: string
  model?: string
}

async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  run: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length)
  let next = 0
  const workers = Array.from({ length: Math.min(Math.max(1, limit), items.length) }, async () => {
    while (true) {
      const index = next
      next += 1
      if (index >= items.length) return
      results[index] = await run(items[index]!, index)
    }
  })
  await Promise.all(workers)
  return results
}

function nowIso(): string {
  return new Date().toISOString()
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message || error.name
  return String(error)
}

function isAbort(error: unknown, signal: AbortSignal): boolean {
  if (signal.aborted) return true
  return error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')
}

function failureOf(error: unknown): LlmFailure {
  const record = error as { code?: unknown; status?: unknown; providerRetryAfterMs?: unknown; requestId?: unknown }
  return {
    message: errorMessage(error),
    code: typeof record.code === 'string' ? record.code : 'request_failed',
    ...(typeof record.status === 'number' ? { status: record.status } : {}),
    ...(typeof record.providerRetryAfterMs === 'number' ? { providerRetryAfterMs: record.providerRetryAfterMs } : {}),
    ...(typeof record.requestId === 'string' ? { requestId: record.requestId } : {}),
  }
}

/**
 * Default agent driver: drives model steps, executes requested tools, and
 * persists user/assistant/tool events into the session log.
 */
export class AgentLoop extends Service {
  static inject = ['agents', 'llm', 'tools', 'systemPrompt']

  private readonly maxSteps: number
  private readonly toolConcurrency: number
  private readonly configuredAgents: readonly ConfiguredAgent[]

  constructor(ctx: Context, config: AgentLoopConfig = {}) {
    super(ctx, 'agentLoop')
    this.maxSteps = config.maxSteps ?? 12
    this.toolConcurrency = Math.max(1, Math.floor(config.toolConcurrency ?? 4))
    this.configuredAgents = config.agents ?? []
    this.validateConfiguredAgents()
  }

  private configuredSessionId(entry: ConfiguredAgent): string {
    return entry.resumeSessionId ?? entry.sessionId ?? `${entry.id}-session`
  }

  private validateConfiguredAgents(): void {
    const ids = new Set<string>()
    const sessions = new Set<string>()
    for (const entry of this.configuredAgents) {
      if (typeof entry.id !== 'string' || entry.id.length === 0) {
        throw new Error('configured agent id must be a non-empty string')
      }
      if (entry.sessionId !== undefined && entry.resumeSessionId !== undefined) {
        throw new Error(`agent "${entry.id}": sessionId and resumeSessionId are mutually exclusive`)
      }
      if (ids.has(entry.id)) throw new Error(`duplicate configured agent id "${entry.id}"`)
      ids.add(entry.id)
      const sessionId = this.configuredSessionId(entry)
      if (sessions.has(sessionId)) {
        throw new Error(`duplicate configured session id "${sessionId}"`)
      }
      sessions.add(sessionId)
    }
  }

  protected async [Service.init](): Promise<void> {
    const agents = this.ctx.get('agents') as AgentService
    for (const entry of this.configuredAgents) {
      const sessionId = this.configuredSessionId(entry)
      try {
        await agents.create({
          id: entry.id,
          sessionId,
          ...(entry.name === undefined ? {} : { name: entry.name }),
          ...(entry.systemPrompt === undefined ? {} : { systemPrompt: entry.systemPrompt }),
          ...(entry.provider === undefined ? {} : { provider: entry.provider }),
          ...(entry.model === undefined ? {} : { model: entry.model }),
        })
      } catch (error) {
        this.reportConfigStartFailed(sessionId, error)
      }
    }
  }

  private reportConfigStartFailed(sessionId: string, error: unknown): void {
    try {
      this.ctx.emit('agent-loop/config-start-failed', { sessionId, error })
    } catch {
      // A failing diagnostic listener must not affect other configured starts.
    }
  }

  private get llm(): LlmService {
    return this.ctx.get('llm') as LlmService
  }

  private get tools(): ToolRegistry {
    return this.ctx.get('tools') as ToolRegistry
  }

  private get systemPrompt(): SystemPromptService {
    return this.ctx.get('systemPrompt') as SystemPromptService
  }

  private async systemFor(agent: Agent, signal: AbortSignal): Promise<{ system?: string; contexts: ContextSnapshotSection[] }> {
    const assembly = await this.systemPrompt.assemble({ scope: agent, signal })
    const parts = [renderPrompt(assembly), agent.systemPrompt ?? ''].filter((part) => part.length > 0)
    return {
      ...(parts.length === 0 ? {} : { system: parts.join('\n\n') }),
      contexts: renderContextSections(assembly),
    }
  }

  async *run(
    agent: Agent,
    input: string | ContentBlock[],
    signal: AbortSignal = new AbortController().signal,
  ): AsyncIterable<KernelEvent> {
    const content: ContentBlock[] = typeof input === 'string'
      ? [{ type: 'text', text: input }]
      : input
    const turn = agent.session.history.filter((event) => event.type === 'turn/start').length + 1
    const message: UserMessage = {
      id: globalThis.crypto.randomUUID(),
      role: 'user',
      content,
      source: { kind: 'user' },
    }
    agent.inbox.insert('next-turn', message)
    let pending = agent.inbox.claim('next-turn', turn)
    await agent.session.append({ type: 'turn/start', at: nowIso(), turn })
    agent.status = 'running'
    this.ctx.emit(scopeTarget(agent, agent), 'agent/status', { agent, status: 'running' })
    this.ctx.emit('turn/start', { agent, session: agent.session })
    yield { type: 'turn/start', sessionId: agent.session.id, agentId: agent.id }

    let stopReason: TurnEndReason = 'end_turn'
    let activeStep: number | undefined
    try {
      let completed = false
      for (let step = 0; step < this.maxSteps; step += 1) {
        signal.throwIfAborted()
        pending.push(...agent.inbox.claim('next-step', turn))
        const decision = await this.ctx.waterfall(
          scopeTarget(agent, agent),
          'agent/pre-step',
          { agent, messages: pending, turn, step, signal },
          () => Promise.resolve({ kind: 'enter' as const, messages: pending }),
        )
        pending = []
        if (decision.kind === 'reject') {
          stopReason = 'rejected'
          completed = true
          break
        }
        if (decision.messages.length === 0 && step === 0) {
          stopReason = 'end_turn'
          completed = true
          break
        }
        for (const entry of decision.messages) {
          await agent.session.append({ type: 'user/message', at: nowIso(), content: entry.content, source: entry.source })
        }
        const prompt = await this.systemFor(agent, signal)
        const runtimeContext = projectRuntimeContext(agent.session, prompt.contexts)
        if (runtimeContext !== undefined) {
          await agent.session.append({ type: 'user/message', at: nowIso(), content: runtimeContext.content, source: runtimeContext.source })
        }
        await agent.session.append({ type: 'step/start', at: nowIso(), turn, step })
        activeStep = step

        const resolved = await this.tools.resolve(
          { sessionId: agent.session.id, agentId: agent.id, runtimeTools: [] },
          signal,
        )
        const system = prompt.system
        let request: LlmRequest = {
          ...(system === undefined ? {} : { system }),
          messages: agent.session.toLlmMessages(),
          tools: resolved.map((tool) => toLlmToolSpec(tool.declaration)),
          ...(agent.provider === undefined ? {} : { provider: agent.provider }),
          ...(agent.model === undefined ? {} : { model: agent.model }),
        }
        const baseConfig = await this.ctx.waterfall(
          scopeTarget(agent, agent),
          'agent/request',
          { agent, turn, step, signal },
          () => Promise.resolve({
            provider: request.provider ?? this.llm.defaultProviderName(),
            model: request.model ?? this.llm.defaultModel() ?? '',
          }),
        )
        request = {
          ...request,
          ...(baseConfig.provider.length > 0 ? { provider: baseConfig.provider } : {}),
          ...(baseConfig.model.length > 0 ? { model: baseConfig.model } : {}),
          ...(baseConfig.reasoningEffort === undefined ? {} : { reasoningEffort: baseConfig.reasoningEffort }),
          ...(baseConfig.temperature === undefined ? {} : { temperature: baseConfig.temperature }),
          ...(baseConfig.maxTokens === undefined ? {} : { maxTokens: baseConfig.maxTokens }),
          ...(baseConfig.stop === undefined ? {} : { stop: baseConfig.stop }),
        }

        await agent.session.append({
          type: 'system/message',
          at: nowIso(),
          text: system ?? '',
        })
        await agent.session.append({
          type: 'request/header',
          at: nowIso(),
          provider: request.provider ?? this.llm.defaultProviderName(),
          ...(request.model === undefined ? {} : { model: request.model }),
          ...(request.reasoningEffort === undefined ? {} : { reasoningEffort: request.reasoningEffort }),
          ...(request.temperature === undefined ? {} : { temperature: request.temperature }),
          ...(request.maxTokens === undefined ? {} : { maxTokens: request.maxTokens }),
          ...(request.stop === undefined ? {} : { stop: request.stop }),
        })

        let text = ''
        const toolCalls: LlmToolCall[] = []
        let providerStop: LlmStopReason | undefined

        while (true) {
          signal.throwIfAborted()
          let emitted = false
          try {
            for await (const chunk of this.llm.stream(request, signal)) {
              if (chunk.type === 'text') {
                if (chunk.text.length === 0) continue
                emitted = true
                text += chunk.text
                yield { type: 'text/delta', sessionId: agent.session.id, text: chunk.text }
              } else if (chunk.type === 'tool-call') {
                emitted = true
                toolCalls.push(chunk.call)
              } else if (chunk.type === 'error') {
                throw new Error(chunk.message)
              } else if (chunk.type === 'done') {
                providerStop = chunk.stopReason
              }
            }
            break
          } catch (error) {
            const action = await this.ctx.waterfall(
              scopeTarget(agent, agent),
              'agent/request-error',
              {
                agent,
                turn,
                step,
                provider: request.provider ?? this.llm.defaultProviderName(),
                failure: failureOf(error),
                retryPolicy: undefined,
                signal,
              },
              () => Promise.resolve(undefined),
            )
            if (action?.kind === 'retry' && !emitted) continue
            throw error
          }
        }

        const assistantContent: ContentBlock[] = text.length > 0
          ? [{ type: 'text', text }]
          : []
        await agent.session.append({
          type: 'assistant/message',
          at: nowIso(),
          content: assistantContent,
          ...(toolCalls.length > 0 ? { toolCalls } : {}),
        })

        if (toolCalls.length === 0) {
          await agent.session.append({ type: 'step/end', at: nowIso(), turn, step })
          activeStep = undefined
          stopReason = providerStop ?? 'end_turn'
          if (agent.inbox.pending('next-step').length > 0) continue
          await this.ctx.serial(
            scopeTarget(agent, agent),
            'agent/turn-stopping',
            { agent, turn, signal },
          )
          if (agent.inbox.pending('next-step').length > 0) continue
          completed = true
          break
        }

        const pendingCalls = toolCalls.map((call) => {
          const callContext: ToolCallContext = {
            sessionId: agent.session.id,
            agentId: agent.id,
            callId: call.id,
            signal,
          }
          const resolvedTool = resolved.find((entry) => entry.declaration.name === call.name)
          return { call, callContext, resolvedTool }
        })
        for (const entry of pendingCalls) {
          await agent.session.append({
            type: 'tool/call',
            at: nowIso(),
            callId: entry.call.id,
            name: entry.call.name,
            args: entry.call.arguments,
          })
          yield {
            type: 'tool/call',
            sessionId: agent.session.id,
            callId: entry.call.id,
            name: entry.call.name,
            args: entry.call.arguments,
          }
        }

        const execute = async (entry: typeof pendingCalls[number]): Promise<ToolResult> => {
          if (entry.resolvedTool === undefined) {
            return {
              content: [{ type: 'text', text: `Unknown tool: ${entry.call.name}` }],
              isError: true,
            }
          }
          try {
            return await this.tools.call(entry.resolvedTool, entry.call.arguments, entry.callContext)
          } catch (error) {
            return {
              content: [{ type: 'text', text: errorMessage(error) }],
              isError: true,
            }
          }
        }

        const allSafe = pendingCalls.every((entry) => entry.resolvedTool?.declaration.concurrencySafe === true)
        const results = allSafe
          ? await mapWithConcurrency(pendingCalls, this.toolConcurrency, execute)
          : await (async () => {
              const sequential: ToolResult[] = []
              for (const entry of pendingCalls) sequential.push(await execute(entry))
              return sequential
            })()

        for (let index = 0; index < pendingCalls.length; index += 1) {
          const entry = pendingCalls[index]!
          const result = results[index]!
          await agent.session.append({
            type: 'tool/result',
            at: nowIso(),
            callId: entry.call.id,
            name: entry.call.name,
            content: result.content,
            ...(result.isError === true ? { isError: true } : {}),
            ...(result.meta !== undefined ? { meta: result.meta } : {}),
          })
          yield {
            type: 'tool/result',
            sessionId: agent.session.id,
            callId: entry.call.id,
            name: entry.call.name,
            content: result.content,
            ...(result.isError === true ? { isError: true } : {}),
            ...(result.meta !== undefined ? { meta: result.meta } : {}),
          }
        }

        await agent.session.append({ type: 'step/end', at: nowIso(), turn, step })
        activeStep = undefined
        stopReason = providerStop ?? 'tool_calls'
      }

      if (!completed) {
        yield {
          type: 'error',
          sessionId: agent.session.id,
          message: `agent exceeded max steps (${this.maxSteps})`,
        }
        stopReason = 'error'
      }
    } catch (error) {
      if (activeStep !== undefined) {
        await agent.session.append({ type: 'step/end', at: nowIso(), turn, step: activeStep })
        activeStep = undefined
      }
      this.ctx.emit(scopeTarget(agent, agent), 'agent/error', agent, error)
      if (isAbort(error, signal)) {
        yield { type: 'error', sessionId: agent.session.id, message: 'turn aborted' }
        stopReason = 'aborted'
      } else {
        yield { type: 'error', sessionId: agent.session.id, message: errorMessage(error) }
        stopReason = 'error'
      }
    } finally {
      await agent.session.append({ type: 'turn/end', at: nowIso(), turn, reason: stopReason })
      this.ctx.emit('turn/end', { agent, session: agent.session, stopReason })
      agent.status = 'idle'
      this.ctx.emit(scopeTarget(agent, agent), 'agent/status', { agent, status: 'idle' })
      yield { type: 'turn/end', sessionId: agent.session.id, stopReason }
    }
  }
}

export default AgentLoop


declare module '@ejunz/cordis' {
  interface Context {
    agentLoop: AgentLoop
  }
}
