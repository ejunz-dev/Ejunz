import type { KernelEvent } from './events.ts'
import type { ContentBlock } from './tool.ts'

/** Input for one user turn. */
export interface AgentTurnInput {
  agentId: string
  sessionId: string
  input: string | ContentBlock[]
}

/** Swappable driver that runs one agent turn. */
export interface AgentDriver {
  run(input: AgentTurnInput, signal: AbortSignal): AsyncIterable<KernelEvent>
}
