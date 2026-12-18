import { Service, type Context } from '@ejunz/cordis'
import type {
  JsonObject,
  ToolCallContext,
  ToolDeclaration,
  ToolHandler,
  ToolResult,
  ToolReturn,
  ToolSource,
  ToolSourceContext,
} from '../contracts/tool.ts'
import type { LlmToolSpec } from '../contracts/llm.ts'
import type { ApprovalHandler, ApprovalRequest, PermissionDecision, ToolPolicy } from '../contracts/policy.ts'
import { validateArguments } from './tool-validate.ts'
import type { ApprovalOutcome, PreToolDecision, ToolExecutionEvent } from '../bus.ts'
import type { Agent, AgentService } from './agent.ts'
import type { ApprovalService } from './approval.ts'
import { scopeTarget } from './scope.ts'

export type ToolErrorCode =
  | 'duplicate_tool'
  | 'invalid_arguments'
  | 'denied'
  | 'timeout'
  | 'execution_failed'

export class ToolError extends Error {
  readonly code: ToolErrorCode

  constructor(code: ToolErrorCode, message: string) {
    super(message)
    this.name = 'ToolError'
    this.code = code
  }
}

interface LocalTool {
  declaration: ToolDeclaration
  handler: ToolHandler
}

/** A tool resolved for one Agent, together with where its implementation lives. */
export interface ResolvedTool {
  declaration: ToolDeclaration
  handler?: ToolHandler
  source?: ToolSource
  sourceContext?: ToolSourceContext
}

export interface ToolRegistryOptions {
  policy?: ToolPolicy
  approval?: ApprovalHandler
}

function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message || error.name
  return String(error)
}

function validateDeclaration(declaration: ToolDeclaration): void {
  if (typeof declaration.name !== 'string' || declaration.name.length === 0) {
    throw new ToolError('execution_failed', 'tool name must be a non-empty string')
  }
  if (typeof declaration.description !== 'string') {
    throw new ToolError('execution_failed', `tool "${declaration.name}" needs a description`)
  }
  if (typeof declaration.parameters !== 'object' || declaration.parameters === null || Array.isArray(declaration.parameters)) {
    throw new ToolError('execution_failed', `tool "${declaration.name}" needs a JSON Schema parameters object`)
  }
  if (declaration.timeoutMs !== undefined && (!Number.isFinite(declaration.timeoutMs) || declaration.timeoutMs <= 0)) {
    throw new ToolError('execution_failed', `tool "${declaration.name}" must use a positive timeoutMs`)
  }
}

function isToolResult(value: ToolReturn): value is ToolResult {
  return (
    typeof value === 'object'
    && value !== null
    && !Array.isArray(value)
    && Array.isArray((value as { content?: unknown }).content)
  )
}

function normalizeReturn(value: ToolReturn): ToolResult {
  if (isToolResult(value)) {
    return {
      content: value.content,
      ...(value.isError === true ? { isError: true } : {}),
      ...(value.meta !== undefined ? { meta: value.meta } : {}),
    }
  }
  if (typeof value === 'string') {
    return { content: [{ type: 'text', text: value }] }
  }
  const text = value === undefined ? 'null' : JSON.stringify(value)
  return { content: [{ type: 'text', text }] }
}

/** Convert a declaration into the tool schema sent to the model. */
export function toLlmToolSpec(declaration: ToolDeclaration): LlmToolSpec {
  return {
    name: declaration.name,
    description: declaration.description,
    parameters: declaration.parameters,
  }
}

/**
 * Tool registry and guarded execution pipeline.
 * Mechanism only: which tools exist comes from registrations and attached sources.
 */
export class ToolRegistry extends Service {
  static inject = []

  private readonly local = new Map<string, LocalTool>()
  private readonly sources = new Set<ToolSource>()
  private readonly policy?: ToolPolicy
  private readonly approval?: ApprovalHandler

  constructor(ctx: Context, options: ToolRegistryOptions = {}) {
    super(ctx, 'tools')
    this.policy = options.policy
    this.approval = options.approval
    ctx.mixin('tools', { attach: 'ToolSource' })
  }

  /** Register an in-process tool. Returns its disposer. */
  register(declaration: ToolDeclaration, handler: ToolHandler): () => void {
    validateDeclaration(declaration)
    if (this.local.has(declaration.name)) {
      throw new ToolError('duplicate_tool', `tool "${declaration.name}" is already registered`)
    }
    return this.ctx.effect(() => {
      const entry: LocalTool = { declaration, handler }
      this.local.set(declaration.name, entry)
      this.ctx.emit('tools/change')
      return () => {
        if (this.local.get(declaration.name) === entry) {
          this.local.delete(declaration.name)
          this.ctx.emit('tools/change')
        }
      }
    }, `tools.register(${declaration.name})`)
  }

  /** Attach a tool source. Returns its disposer. */
  attach(source: ToolSource): () => void {
    return this.ctx.effect(() => {
      this.sources.add(source)
      this.ctx.emit('tools/change')
      return () => {
        if (this.sources.delete(source)) this.ctx.emit('tools/change')
      }
    }, 'tools.attach()')
  }

  /** Resolve local tools and every attached source's catalog for one Agent. */
  async resolve(context: ToolSourceContext, signal: AbortSignal): Promise<ResolvedTool[]> {
    const resolved: ResolvedTool[] = []
    const names = new Set<string>()

    for (const entry of this.local.values()) {
      if (names.has(entry.declaration.name)) {
        throw new ToolError('duplicate_tool', `tool "${entry.declaration.name}" is registered more than once`)
      }
      names.add(entry.declaration.name)
      resolved.push({ declaration: entry.declaration, handler: entry.handler })
    }

    let runtimeTools: readonly ToolDeclaration[] = resolved.map((tool) => tool.declaration)
    for (const source of this.sources) {
      const catalog = await source.catalog(signal, {
        sessionId: context.sessionId,
        agentId: context.agentId,
        runtimeTools,
      })
      for (const declaration of catalog) {
        validateDeclaration(declaration)
        if (names.has(declaration.name)) {
          throw new ToolError('duplicate_tool', `tool "${declaration.name}" is declared by more than one source`)
        }
        names.add(declaration.name)
        resolved.push({ declaration, source })
      }
      runtimeTools = resolved.map((tool) => tool.declaration)
    }

    for (const tool of resolved) {
      if (tool.source !== undefined) {
        tool.sourceContext = {
          sessionId: context.sessionId,
          agentId: context.agentId,
          runtimeTools,
        }
      }
    }
    return resolved
  }

  /** Declarations currently visible to one Agent. */
  async declarations(context: ToolSourceContext, signal: AbortSignal): Promise<ToolDeclaration[]> {
    return (await this.resolve(context, signal)).map((tool) => tool.declaration)
  }

  /** The kernel's built-in policy verdict, exposed to pre-execute listeners through `next()`. */
  private async policyDecision(
    declaration: ToolDeclaration,
    args: JsonObject,
    context: ToolCallContext,
  ): Promise<PreToolDecision> {
    let decision: PermissionDecision = declaration.requiresApproval === true ? 'ask' : 'allow'
    if (this.policy !== undefined) {
      decision = await this.policy.authorize({
        sessionId: context.sessionId,
        agentId: context.agentId,
        callId: context.callId,
        declaration,
        args,
      })
    }
    if (decision === 'deny') return { kind: 'deny', reason: `tool "${declaration.name}" is not permitted` }
    if (decision === 'ask') return { kind: 'ask' }
    return { kind: 'allow' }
  }

  private agentFor(agentId: string): Agent | undefined {
    const agents = this.ctx.get('agents') as AgentService | undefined
    return agents?.get(agentId)
  }

  /** Execute one resolved tool through validation, policy, timeout, and normalization. */
  async call(tool: ResolvedTool, args: JsonObject, context: ToolCallContext): Promise<ToolResult> {
    const carrier = scopeTarget(this, this.agentFor(context.agentId))
    const { declaration } = tool
    const violations = validateArguments(declaration.parameters, args)
    if (violations.length > 0) {
      throw new ToolError('invalid_arguments', `${declaration.name}: ${violations.join('; ')}`)
    }

    const execution: ToolExecutionEvent = {
      name: declaration.name,
      arguments: args,
      sessionId: context.sessionId,
      agentId: context.agentId,
      callId: context.callId,
      declaration,
      signal: context.signal,
    }
    const decision = await this.ctx.waterfall(
      carrier,
      'tools/pre-execute',
      execution,
      () => this.policyDecision(declaration, args, context),
    )
    if (decision.kind === 'deny') {
      throw new ToolError('denied', decision.reason)
    }
    if (decision.kind === 'ask') {
      const request: ApprovalRequest = {
        sessionId: context.sessionId,
        agentId: context.agentId,
        callId: context.callId,
        declaration,
        args,
        signal: context.signal,
        ...(decision.reason === undefined ? {} : { reason: decision.reason }),
      }
      const service = this.ctx.get('approval') as ApprovalService | undefined
      const outcome: ApprovalOutcome = service !== undefined
        ? await service.request(request)
        : this.approval === undefined
          ? 'unavailable'
          : (await this.approval.request(request)) ? 'allowed-once' : 'rejected'
      if (outcome === 'unavailable') {
        throw new ToolError('denied', `tool "${declaration.name}" requires approval but no approval handler is configured`)
      }
      if (outcome !== 'allowed-once') {
        throw new ToolError('denied', `tool "${declaration.name}" was not approved`)
      }
    }

    const timeout = declaration.timeoutMs === undefined ? undefined : AbortSignal.timeout(declaration.timeoutMs)
    const callSignal = timeout === undefined ? context.signal : AbortSignal.any([context.signal, timeout])
    const executionContext: ToolCallContext = { ...context, signal: callSignal }
    const dispatchExecution: ToolExecutionEvent = { ...execution, signal: callSignal }

    try {
      const value = await this.ctx.waterfall(carrier, 'tools/execute', dispatchExecution, async () => {
        if (tool.handler !== undefined) {
          return await tool.handler(args, executionContext)
        }
        if (tool.source !== undefined) {
          return await tool.source.call(
            declaration.name,
            args,
            tool.sourceContext ?? {
              sessionId: context.sessionId,
              agentId: context.agentId,
              runtimeTools: [],
            },
            callSignal,
          )
        }
        throw new ToolError('execution_failed', `tool "${declaration.name}" has no implementation`)
      })
      const normalized = normalizeReturn(value)
      const final = await this.ctx.waterfall(
        carrier,
        'tools/post-execute',
        dispatchExecution,
        normalized,
        () => Promise.resolve(normalized),
      )
      this.ctx.emit(carrier, 'tools/result', dispatchExecution, final)
      return final
    } catch (error) {
      if (error instanceof ToolError) throw error
      if (timeout !== undefined && callSignal.aborted && !context.signal.aborted) {
        throw new ToolError('timeout', `tool "${declaration.name}" timed out after ${declaration.timeoutMs}ms`)
      }
      throw new ToolError('execution_failed', `tool "${declaration.name}" failed: ${messageOf(error)}`)
    }
  }

  /** Resolve and execute a tool by name. */
  async executeByName(name: string, args: JsonObject, context: ToolCallContext): Promise<ToolResult> {
    const resolved = await this.resolve(
      { sessionId: context.sessionId, agentId: context.agentId, runtimeTools: [] },
      context.signal,
    )
    const tool = resolved.find((entry) => entry.declaration.name === name)
    if (tool === undefined) {
      throw new ToolError('execution_failed', `unknown tool "${name}"`)
    }
    return await this.call(tool, args, context)
  }
}

export default ToolRegistry


declare module '@ejunz/cordis' {
  interface Context {
    tools: ToolRegistry
    /** Shorthand for {@link ToolRegistry.attach}. */
    ToolSource: ToolRegistry['attach']
  }
}
