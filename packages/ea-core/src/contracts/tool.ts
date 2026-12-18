/** Lossless JSON value, the data shape extension boundaries exchange. */
export type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue }

/** JSON object value. */
export type JsonObject = { [key: string]: JsonValue }

/** A JSON Schema node, as declared by tools. */
export interface JsonSchema {
  type?: string | readonly string[]
  properties?: Record<string, JsonSchema>
  required?: readonly string[]
  items?: JsonSchema
  enum?: readonly JsonValue[]
  description?: string
  [key: string]: unknown
}

/** A model-visible content block. */
export type ContentBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; mimeType: string; data: string }

/** How a tool is declared to the model. */
export interface ToolDeclaration {
  /** Tool name the model calls. */
  name: string
  /** Model-facing description. */
  description: string
  /** Parameter JSON Schema. */
  parameters: JsonSchema
  /** Optional schema for the tool's canonical value. */
  outputSchema?: JsonSchema
  /** Cooperative execution timeout in milliseconds. */
  timeoutMs?: number
  /** Whether this tool may run alongside sibling calls. */
  concurrencySafe?: boolean
  /** Whether a host policy should treat this tool as approval-requiring. */
  requiresApproval?: boolean
}

/** Identity and cancellation for one tool execution. */
export interface ToolCallContext {
  sessionId: string
  agentId: string
  callId: string
  signal: AbortSignal
}

/** The canonical result of a tool execution. */
export interface ToolResult {
  content: ContentBlock[]
  isError?: boolean
  meta?: JsonValue
}

/** What a tool handler may return; the kernel normalizes it. */
export type ToolReturn = ToolResult | string | JsonValue

/** In-process tool handler. */
export type ToolHandler = (
  args: JsonObject,
  context: ToolCallContext,
) => Promise<ToolReturn> | ToolReturn

/** Context a tool source uses to resolve its catalog and calls. */
export interface ToolSourceContext {
  sessionId: string
  agentId: string
  /** Tools the runtime already has before this source's catalog. */
  runtimeTools: readonly ToolDeclaration[]
}

/** A source that supplies tools, local or remote. */
export interface ToolSource {
  catalog(signal: AbortSignal, context: ToolSourceContext): Promise<readonly ToolDeclaration[]>
  call(
    name: string,
    args: JsonObject,
    context: ToolSourceContext,
    signal: AbortSignal,
  ): Promise<ToolReturn>
}
