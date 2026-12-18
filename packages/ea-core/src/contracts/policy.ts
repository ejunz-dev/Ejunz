import type { JsonObject, ToolDeclaration } from './tool.ts'

/** What a policy says about one tool call. */
export type PermissionDecision = 'allow' | 'deny' | 'ask'

/** Per-session approval policy. */
export type ApprovalPolicy = 'ask' | 'never'

/** Input to a tool policy evaluation. */
export interface ToolAuthorization {
  sessionId: string
  agentId: string
  callId: string
  declaration: ToolDeclaration
  args: JsonObject
}

/** Consumer-supplied tool permission policy. */
export interface ToolPolicy {
  authorize(input: ToolAuthorization): PermissionDecision | Promise<PermissionDecision>
}

/** Request shown to a user to approve one tool call. */
export interface ApprovalRequest extends ToolAuthorization {
  reason?: string
  /** Caller cancellation signal for the pending decision. */
  signal?: AbortSignal
}

/** Consumer-supplied approval channel. */
export interface ApprovalHandler {
  request(input: ApprovalRequest): Promise<boolean>
}
