import type { ContentBlock, JsonObject, JsonValue } from './tool.ts'
import type { TurnEndReason } from './session.ts'

/** Live events yielded while one agent turn runs. */
export type KernelEvent =
  | { type: 'turn/start'; sessionId: string; agentId: string }
  | { type: 'text/delta'; sessionId: string; text: string }
  | { type: 'tool/call'; sessionId: string; callId: string; name: string; args: JsonObject }
  | {
      type: 'tool/result'
      sessionId: string
      callId: string
      name: string
      content: ContentBlock[]
      isError?: boolean
      meta?: JsonValue
    }
  | { type: 'turn/end'; sessionId: string; stopReason: TurnEndReason }
  | { type: 'error'; sessionId: string; message: string }
