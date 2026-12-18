import type { LlmChunk, LlmRequest, LlmStopReason, MessageSource } from './contracts/llm.ts'
import type { SessionEvent, TurnEndReason } from './contracts/session.ts'
import type { GoalChanged } from './contracts/goal.ts'
import type { ApprovalRequest } from './contracts/policy.ts'
import type { ContentBlock, JsonObject, ToolDeclaration, ToolResult, ToolReturn } from './contracts/tool.ts'
import type { Agent } from './kernel/agent.ts'
import type { ApprovalService } from './kernel/approval.ts'
import type { ScopeKey, Scoped } from './kernel/scope.ts'
import type { Session } from './kernel/session.ts'
import type { SystemPromptService } from './kernel/system-prompt.ts'
import type { ToolRegistry } from './kernel/tools.ts'

/** One pending tool call as delivered to Cordis event listeners. */
export interface ToolExecutionEvent {
  /** Tool name the model called. */
  name: string
  /** Parsed, validated arguments. */
  arguments: JsonObject
  sessionId: string
  agentId: string
  callId: string
  declaration: ToolDeclaration
  signal: AbortSignal
}

/** Decision returned by the `tools/pre-execute` waterfall. */
export type PreToolDecision =
  | { kind: 'allow' }
  | { kind: 'deny'; reason: string }
  | { kind: 'ask'; reason?: string }

export interface TurnStartEvent {
  agent: Agent
  session: Session
}

export interface TurnEndEvent extends TurnStartEvent {
  stopReason: TurnEndReason
}

// ---- Feature-service payloads -------------------------------------------------
// The kernel does not own these services yet, but their event contracts are
// declared here so listeners can already subscribe.

/** Agent status changed (`idle` ⇄ `running`). */
export type AgentStatus = 'idle' | 'running'

/** A user message queued in an agent inbox. */
export interface UserMessage {
  id: string
  role: 'user'
  content: ContentBlock[]
  source: MessageSource
}

/** Why an agent's session lifecycle started. */
export type SessionStartSource = 'startup' | 'resume' | 'clear' | 'compact'

/** Decision returned by the `agent/pre-step` waterfall. */
export type PreStepDecision =
  | { kind: 'reject' }
  | { kind: 'enter'; messages: UserMessage[] }

/** Action returned by `agent/request-error` to retry a failed request. */
export type RequestErrorAction = { kind: 'retry' } | undefined

/** Frozen call configuration for one model request. */
export interface LlmCallConfig {
  provider: string
  model: string
  reasoningEffort?: string
  temperature?: number
  maxTokens?: number
  stop?: string[]
}

/** Serializable facts about a failed model request. */
export interface LlmFailure {
  readonly message: string
  readonly code: string
  readonly status?: number
  readonly providerRetryAfterMs?: number
  readonly requestId?: string
}

export interface ResolvedRetryBackoff {
  readonly initialDelayMs: number
  readonly maxDelayMs: number
  readonly jitterRatio: number
}

export interface ResolvedNormalRetryPolicy extends ResolvedRetryBackoff {
  readonly mode: 'normal'
  readonly maxRetries: number
  readonly retryableCodes: readonly string[]
}

export interface ResolvedAlwaysRetryPolicy extends ResolvedRetryBackoff {
  readonly mode: 'always'
}

export type ResolvedRetryPolicy = ResolvedNormalRetryPolicy | ResolvedAlwaysRetryPolicy

/** Per-assembly context passed through the `system-prompt/assemble` waterfall. */
export interface AssembleContext {
  scope?: ScopeKey
  signal?: AbortSignal
}

export interface PromptAssembly {
  sections: Array<{ name: string; text: string }>
  contexts: Array<{ name: string; text: string }>
  tools: readonly unknown[]
  variables: Record<string, string | undefined>
}

export type CredentialRef = string

export type SettingsNamespace = string

export type SettingsUpdateSource = 'update' | 'provider'

export interface SubagentProvider {
  readonly name: string
}

export interface SubagentRunInfo {
  readonly runId: string
  readonly provider: string
  readonly id: string
  readonly local: boolean
}

export interface SubagentRunEndInfo {
  readonly runId: string
  readonly provider: string
  readonly id: string
  readonly local: boolean
  readonly stopReason: string
  readonly lastAssistantMessage?: ContentBlock[]
}

export type ApprovalOutcome = 'allowed-once' | 'rejected' | 'cancelled' | 'unavailable'

/** Request passed to the `approval/request` waterfall. */
export interface ApprovalEventRequest extends ApprovalRequest {
  /** The live agent, when the call belongs to a registered agent. */
  readonly agent?: Agent
  readonly toolName: string
}

export interface WorkflowPhase {
  title: string
  detail?: string
  provider?: string
  model?: string
}

export interface WorkflowMeta {
  name: string
  description: string
  whenToUse?: string
  phases?: WorkflowPhase[]
}

export interface WorkflowRunInfo {
  id: string
  meta: WorkflowMeta
}

export interface WorkflowAgentInfo {
  seq: number
  label: string
  phase?: string
  childId: string
}

export type WorkflowAgentOutcome = 'completed' | 'failed' | 'cancelled'

export interface WorkflowAgentEndInfo extends WorkflowAgentInfo {
  outcome: WorkflowAgentOutcome
}

export type WorkflowStopReason = 'completed' | 'cancelled' | 'error'

export interface WorkflowResultInfo {
  stopReason: WorkflowStopReason
  error?: string
  agentsStarted: number
}

export type SessionTelemetrySeverity = 'info' | 'warn' | 'error'

export interface SessionTelemetryRecord {
  channel: 'ledger' | 'ops'
  time: number
  severity: SessionTelemetrySeverity
  attributes: Record<string, string | number>
  body: unknown
}

export interface DomainChangedBase {
  readonly domain: string
  readonly table: string
  readonly key: string
}

export interface DomainChangedPut extends DomainChangedBase {
  readonly operation: 'put'
  readonly value: unknown
}

export interface DomainChangedDeleted extends DomainChangedBase {
  readonly operation: 'deleted'
  readonly value?: never
}

export type DomainChanged = DomainChangedPut | DomainChangedDeleted

export interface CordisInspectQueryRequest {
  requestId: string
  agentId: string
  provider: string
  method: string
  input?: unknown
}

export interface CordisInspectQueryResolved {
  requestId: string
}

export type CordisDynamicRunMode = 'run' | 'update'

export type RequestRunOutcome = 'approved' | 'completed' | 'rejected' | 'cancelled' | 'failed'

export interface DynamicCordisPackage {
  pluginId: string
  packageId: string
  pluginRunId: string
  name: string
}

export interface DynamicCordisRunRequest {
  requestId: string
  agentId: string
  pluginId: string
  packageId: string
  mode: CordisDynamicRunMode
  name: string
  purpose: string
  requiresApproval: boolean
}

export interface DynamicCordisRequestResolved {
  requestId: string
  outcome: RequestRunOutcome
}

export interface DynamicCordisRetracted {
  pluginId: string
  packageId: string
  pluginRunId: string
}

export type FsVersion = string

export type FsObservation =
  | { readonly kind: 'present'; readonly version: FsVersion }
  | { readonly kind: 'absent' }

export interface FsTarget {
  targetKey: string
  displayPath: string
}

export type FsWriteIntent =
  | { kind: 'createIfAbsent' }
  | { kind: 'replaceIfVersion'; version: FsVersion }

/** Kernel event map. Consumers subscribe through `ctx.on(name, listener)`. */
export interface EventMap {
  /** Emitted after an Agent is registered by the agent service. */
  'agent/created'(this: Scoped<Agent>, agent: Agent): void
  /** Emitted after an Agent is removed from the agent service. */
  'agent/disposed'(this: Scoped<Agent>, agent: Agent): void
  /** Emitted when a turn fails with an error. */
  'agent/error'(this: Scoped<Agent>, agent: Agent, error: unknown): void
  /** Emitted before each model step of a turn. */
  /**
   * Reject a proposed step or replace the messages entering it. Calling
   * `next()` accepts the claimed messages unchanged.
   */
  'agent/pre-step'(
    this: Scoped<Agent>,
    payload: { agent: Agent; messages: UserMessage[]; turn: number; step: number; signal: AbortSignal },
    next: () => Promise<PreStepDecision>,
  ): Promise<PreStepDecision>
  /** Agent status changed (`idle` ⇄ `running`). */
  'agent/status'(this: Scoped<Agent>, payload: { agent: Agent; status: AgentStatus }): void
  /** One message entered the live agent inbox. */
  'agent/inbox/inserted'(this: Scoped<Agent>, payload: { agent: Agent; message: UserMessage }): void
  /** One message was claimed from the live inbox for an open turn. */
  'agent/inbox/claimed'(this: Scoped<Agent>, payload: { agent: Agent; message: UserMessage; turn: number }): void
  /** One message was discarded from the live inbox. */
  'agent/inbox/discarded'(this: Scoped<Agent>, payload: { agent: Agent; message: UserMessage }): void
  /** An agent's session lifecycle began. */
  'agent/session-start'(this: Scoped<Agent>, payload: { agent: Agent; source: SessionStartSource }): void
  /**
   * Replace the frozen call configuration for a model request.
   * Call `next()` to keep the machine's resolved configuration.
   */
  'agent/request'(
    this: Scoped<Agent>,
    payload: { agent: Agent; turn: number; step: number; signal: AbortSignal },
    next: () => Promise<LlmCallConfig>,
  ): Promise<LlmCallConfig>
  /**
   * Handle one failed model-request attempt before the loop retries or closes
   * its step. Return `{ kind: 'retry' }` without calling `next()` when you own
   * recovery; otherwise call `next()`.
   */
  'agent/request-error'(
    this: Scoped<Agent>,
    payload: {
      agent: Agent
      turn: number
      step: number
      provider: string
      failure: LlmFailure
      retryPolicy: ResolvedRetryPolicy | undefined
      signal: AbortSignal
    },
    next: () => Promise<RequestErrorAction>,
  ): Promise<RequestErrorAction>
  /** The turn is about to close; awaited before the boundary commits. */
  'agent/turn-stopping'(
    this: Scoped<Agent>,
    payload: { agent: Agent; turn: number; signal: AbortSignal },
  ): Promise<void> | void
  /** A declarative agent entry failed before it could publish a live agent. */
  'agent-loop/config-start-failed'(payload: { sessionId: string; error: unknown }): void
  /** Emitted when a user turn begins. */
  'turn/start'(event: TurnStartEvent): void
  /** Emitted once a user turn settles, including error turns. */
  'turn/end'(event: TurnEndEvent): void
  /** Emitted after a session is created or loaded into the session service. */
  'session/created'(this: Scoped<Session>, session: Session): void
  /** Emitted when a session is removed from the session service. */
  'session/disposed'(this: Scoped<Session>, session: Session): void
  /** Emitted after one session event has been appended and persisted. */
  'session/event'(this: Scoped<Session>, session: Session, event: SessionEvent): void
  /** Awaited durability checkpoint: every listener runs and the caller awaits all of them. */
  'session/flush'(this: Scoped<Session>, session: Session): Promise<void> | void
  /**
   * Waterfall over assembled sections, contexts, tools, and variables.
   * Call `next()` to accept the kernel's assembly.
   */
  'system-prompt/assemble'(
    this: Scoped<SystemPromptService>,
    assembly: PromptAssembly,
    context: AssembleContext,
    next: () => Promise<PromptAssembly>,
  ): Promise<PromptAssembly>
  /** Emitted when a system prompt section is added, replaced, or removed. */
  'system-prompt/change'(): void
  /** Emitted when the model-provider topology or configurable-provider directory changes. */
  'llm/adapters-updated'(): void
  /**
   * Around-stream waterfall for every model request.
   * Call `next()` to reach the configured provider's stream.
   */
  'llm/stream'(request: LlmRequest, signal: AbortSignal, next: () => AsyncIterable<LlmChunk>): AsyncIterable<LlmChunk>
  /**
   * Decide allow / deny / ask before a tool is dispatched.
   * Call `next()` to delegate to the kernel's built-in policy decision.
   */
  'tools/pre-execute'(this: Scoped<ToolRegistry>, exec: ToolExecutionEvent, next: () => Promise<PreToolDecision>): Promise<PreToolDecision>
  /**
   * Around-dispatch waterfall for timeout, retry, or metrics.
   * Call `next()` to run the tool implementation.
   */
  'tools/execute'(this: Scoped<ToolRegistry>, exec: ToolExecutionEvent, next: () => Promise<ToolReturn>): Promise<ToolReturn>
  /**
   * Accept or replace a normalized tool result.
   * Call `next()` to accept the result unchanged.
   */
  'tools/post-execute'(this: Scoped<ToolRegistry>, exec: ToolExecutionEvent, result: ToolResult, next: () => Promise<ToolResult>): Promise<ToolResult>
  /** Emitted with the final result after post-execute normalization. */
  'tools/result'(this: Scoped<ToolRegistry>, exec: ToolExecutionEvent, result: Readonly<ToolResult>): void
  /** Emitted when the registered or attached tool set changes. */
  'tools/change'(): void
  /**
   * Ask composed answerers for one decision. Return an outcome to claim the
   * request or call `next()`.
   */
  'approval/request'(this: Scoped<ApprovalService>, req: ApprovalEventRequest, next: () => Promise<ApprovalOutcome>): Promise<ApprovalOutcome>
  /** Goal mutation accepted by one live agent. */
  'goal/changed'(this: Scoped<Agent>, payload: { agent: Agent; change: GoalChanged }): void
  /** A workflow run started. */
  'workflow/start'(info: WorkflowRunInfo): void
  /** The script entered a phase. */
  'workflow/phase'(info: WorkflowRunInfo, title: string): void
  /** The script emitted a narration line. */
  'workflow/log'(info: WorkflowRunInfo, message: string): void
  /** One `agent()` call established a published child run. */
  'workflow/agent-start'(info: WorkflowRunInfo, agent: WorkflowAgentInfo): void
  /** One `agent()` call settled. */
  'workflow/agent-end'(info: WorkflowRunInfo, agent: WorkflowAgentEndInfo): void
  /** A workflow run settled. */
  'workflow/end'(info: WorkflowRunInfo, result: WorkflowResultInfo): void
  /** A subagent provider became resolvable in the registry. */
  'subagent/provider-added'(provider: SubagentProvider): void
  /** A subagent provider left the registry. */
  'subagent/provider-removed'(name: string): void
  /** A provider established a published child. */
  'subagent/start'(info: SubagentRunInfo): void
  /** A published child settled. */
  'subagent/end'(info: SubagentRunEndInfo): void
  /** Committed change to one registered settings namespace's resolved value. */
  'settings/updated'(ns: SettingsNamespace, next: unknown, prev: unknown, source: SettingsUpdateSource): void
  /** One registered settings namespace's raw user section changed. */
  'settings/document-updated'(ns: SettingsNamespace, revision: number): void
  /** Committed change to a provider-managed credential source. */
  'credentials/updated'(ref: CredentialRef): void
  /** Single-slot decision for the next filesystem write. */
  'fs/write-intent'(
    target: FsTarget,
    actor: object | undefined,
    next: () => FsWriteIntent | undefined | Promise<FsWriteIntent | undefined>,
  ): Promise<FsWriteIntent | undefined>
  /** Single-slot decision for the next filesystem edit. */
  'fs/edit-intent'(
    target: FsTarget,
    actor: object | undefined,
    next: () => { version: FsVersion } | undefined | Promise<{ version: FsVersion } | undefined>,
  ): Promise<{ version: FsVersion } | undefined>
  /** Record an authoritative positive or negative filesystem observation. */
  'fs/observed'(target: FsTarget, observation: FsObservation, actor: object | undefined): void
  /** A command was registered or unregistered. */
  'commands/change'(): void
  /** A skill provider, runtime contribution, or catalog may have changed. */
  'skills/change'(): void
  /** Transform one outbound telemetry record before it reaches the backend. */
  'session-telemetry/record'(record: SessionTelemetryRecord, next: () => SessionTelemetryRecord): SessionTelemetryRecord
  /** A domain record or global singleton changed after durable acknowledgement. */
  'domain/changed'(change: DomainChanged): void
  /** A Client-bearing Cordis activation needs a browser page. */
  '@ejunz/cordis/request-run'(request: DynamicCordisRunRequest): void
  /** A pending Client activation request left the answerable state. */
  '@ejunz/cordis/request-run-resolved'(resolved: DynamicCordisRequestResolved): void
  /** One exact Plugin/Package activation is now live in the Host. */
  '@ejunz/cordis/dynamic-package'(pkg: DynamicCordisPackage): void
  /** One exact activation was withdrawn. */
  '@ejunz/cordis/dynamic-retract'(retracted: DynamicCordisRetracted): void
  /** Request a live read-only query from the Client inspect registry. */
  '@ejunz/cordis/inspect-query'(request: CordisInspectQueryRequest): void
  /** Notify every Client that an inspect query has settled or been cancelled. */
  '@ejunz/cordis/inspect-query-resolved'(resolved: CordisInspectQueryResolved): void
  /** A connection generation was (re-)established. */
  'connection/reset'(): void
}

declare module '@ejunz/cordis' {
  interface Events extends EventMap {}
}
