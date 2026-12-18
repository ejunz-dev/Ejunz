import type { LlmStopReason, LlmToolCall, MessageSource } from './llm.ts'
import type { GoalChanged } from './goal.ts'
import type { ApprovalPolicy } from './policy.ts'
import type { ContentBlock, JsonObject, JsonValue } from './tool.ts'

interface SessionEventBase {
  /** ISO timestamp of when the kernel recorded the event. */
  at: string
}

export interface UserMessageEvent extends SessionEventBase {
  type: 'user/message'
  content: ContentBlock[]
  /** Producer provenance; omitted on older persisted events. */
  source?: MessageSource
}

export interface AssistantMessageEvent extends SessionEventBase {
  type: 'assistant/message'
  content: ContentBlock[]
  toolCalls?: LlmToolCall[]
}

export interface ToolCallEvent extends SessionEventBase {
  type: 'tool/call'
  callId: string
  name: string
  args: JsonObject
}

export interface ToolResultEvent extends SessionEventBase {
  type: 'tool/result'
  callId: string
  name: string
  content: ContentBlock[]
  isError?: boolean
  meta?: JsonValue
}

/** Why a turn closed. */
export type TurnEndReason = LlmStopReason | 'error' | 'aborted' | 'rejected'

export interface SessionGoalChangeEvent extends SessionEventBase {
  type: 'goal/change'
  change: GoalChanged
}

export interface SessionSystemMessageEvent extends SessionEventBase {
  type: 'system/message'
  text: string
}

export interface SessionApprovalPolicyEvent extends SessionEventBase {
  type: 'approval/policy'
  policy: ApprovalPolicy
}

export interface SessionApprovalAskedEvent extends SessionEventBase {
  type: 'approval/asked'
  id: string
  toolName: string
  callId?: string
  reason?: string
}

export interface SessionApprovalDecidedEvent extends SessionEventBase {
  type: 'approval/decided'
  id: string
  outcome: 'allowed-once' | 'rejected' | 'cancelled' | 'unavailable'
}

export interface SessionRequestHeaderEvent extends SessionEventBase {
  type: 'request/header'
  provider: string
  model?: string
  reasoningEffort?: string
  temperature?: number
  maxTokens?: number
  stop?: string[]
}

export interface SessionTurnStart extends SessionEventBase {
  type: 'turn/start'
  turn: number
}

export interface SessionStepStart extends SessionEventBase {
  type: 'step/start'
  turn: number
  step: number
}

export interface SessionStepEnd extends SessionEventBase {
  type: 'step/end'
  turn: number
  step: number
}

export interface SessionTurnEnd extends SessionEventBase {
  type: 'turn/end'
  turn: number
  reason: TurnEndReason
}

export type SessionEvent =
  | UserMessageEvent
  | AssistantMessageEvent
  | ToolCallEvent
  | ToolResultEvent
  | SessionTurnStart
  | SessionStepStart
  | SessionStepEnd
  | SessionTurnEnd
  | SessionGoalChangeEvent
  | SessionSystemMessageEvent
  | SessionApprovalPolicyEvent
  | SessionApprovalAskedEvent
  | SessionApprovalDecidedEvent
  | SessionRequestHeaderEvent

/** One derived state folded over a session's committed event log. */
export interface SessionProjection<T> {
  readonly name: string
  initial(): T
  apply(state: T, event: SessionEvent): T
}

/** Pluggable durable log for session events. */
export interface SessionStore {
  load(sessionId: string): Promise<SessionEvent[]>
  append(sessionId: string, event: SessionEvent): Promise<void>
  delete?(sessionId: string): Promise<void>
  /** Optional durability checkpoint for buffered appends. */
  flush?(): Promise<void>
  /** Optional list of durable session ids for recovery and query. */
  list?(): Promise<string[]>
}
