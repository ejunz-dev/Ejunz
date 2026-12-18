import type { ContentBlock, JsonObject, JsonSchema } from './tool.ts'

/** Why the model stopped producing for one step. */
export type LlmStopReason = 'end_turn' | 'tool_calls' | 'max_tokens' | 'stop'

/** One tool call requested by the model. */
export interface LlmToolCall {
  id: string
  name: string
  arguments: JsonObject
}

/** Tool schema sent to the model. */
export interface LlmToolSpec {
  name: string
  description: string
  parameters: JsonSchema
}

/** Semantic shape of a producer-supplied context message. */
export type ContextForm = 'instructions' | 'catalog' | 'snapshot' | 'notice' | 'relay' | 'recall'

/** One named contribution inside a snapshot-form context message. */
export interface ContextSnapshotSection {
  readonly name: string
  readonly text: string
}

/** Producer-declared shape fields mixed into a context source. */
export interface ContextFormed {
  form?: ContextForm
  sections?: readonly ContextSnapshotSection[]
  summary?: string
}

export interface UserMessageSource { kind: 'user' }
export interface PluginMessageSource { kind: 'plugin'; plugin: string }
export interface SystemPromptMessageSource { kind: 'system-prompt' }
export interface RuntimeContextMessageSource { kind: 'runtime-context' }
export interface TimeContextMessageSource { kind: 'time-context' }
export interface UserApprovalMessageSource { kind: 'user-approval' }

/**
 * Open registry of message source kinds. Packages add their own kinds with
 * declaration merging, so the kernel never needs a central enum.
 */
export interface MessageSourceMap {
  user: UserMessageSource
  plugin: PluginMessageSource & ContextFormed
  'system-prompt': SystemPromptMessageSource
  'runtime-context': RuntimeContextMessageSource & ContextFormed
  'time-context': TimeContextMessageSource & ContextFormed
  'user-approval': UserApprovalMessageSource & ContextFormed
}

/** Any known message source, derived from the merge-extensible map. */
export type MessageSource = MessageSourceMap[keyof MessageSourceMap]

export interface LlmUserMessage {
  role: 'user'
  content: ContentBlock[]
  /** Producer provenance retained alongside the model-visible message. */
  source?: MessageSource
}

export interface LlmAssistantMessage {
  role: 'assistant'
  content: ContentBlock[]
  toolCalls?: LlmToolCall[]
}

export interface LlmToolMessage {
  role: 'tool'
  toolCallId: string
  name: string
  content: ContentBlock[]
  isError?: boolean
}

export type LlmMessage = LlmUserMessage | LlmAssistantMessage | LlmToolMessage

/** One model request for a single agent step. */
export interface LlmRequest {
  system?: string
  messages: readonly LlmMessage[]
  tools: readonly LlmToolSpec[]
  /** Registered adapter name; the kernel's default adapter is used when absent. */
  provider?: string
  model?: string
  temperature?: number
  maxTokens?: number
  stop?: string[]
  reasoningEffort?: string
}

/** Incremental output of a provider stream. */
export type LlmChunk =
  | { type: 'text'; text: string }
  | { type: 'tool-call'; call: LlmToolCall }
  | { type: 'done'; stopReason?: LlmStopReason }
  | { type: 'error'; message: string }

/** Consumer-supplied model provider. */
export interface LlmProvider {
  stream(request: LlmRequest, signal: AbortSignal): AsyncIterable<LlmChunk>
}
