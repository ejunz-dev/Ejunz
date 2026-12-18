import type { Context } from '@ejunz/cordis'
import type { ToolDeclaration } from '../contracts/tool.ts'
import type { AgentService } from '../kernel/agent.ts'
import type { SubagentService } from '../kernel/subagent.ts'

const declaration: ToolDeclaration = {
  name: 'subagent',
  description: 'Delegate a task to a child agent and return its result.',
  parameters: {
    type: 'object',
    properties: {
      prompt: { type: 'string', description: 'Task prompt for the child agent.' },
      label: { type: 'string', description: 'Optional display label and child name.' },
      provider: { type: 'string', description: 'Optional registered subagent provider name.' },
      systemPrompt: { type: 'string', description: 'Optional extra system prompt for the child.' },
    },
    required: ['prompt'],
  },
}

/** Optional model-facing `subagent` tool bundle. */
export const SubagentTools = {
  name: 'ea-core-tool-subagent',
  inject: ['tools', 'subagents', 'agents'],
  apply(ctx: Context): void {
    ctx.ToolSource({
      async catalog() {
        return [declaration]
      },
      async call(toolName, args, context, signal) {
        if (toolName !== declaration.name) throw new Error(`unknown tool: ${toolName}`)
        if (typeof args.prompt !== 'string' || args.prompt.length === 0) {
          throw new Error('prompt must be a non-empty string')
        }
        const agents = ctx.get('agents') as AgentService
        const subagents = ctx.get('subagents') as SubagentService
        const parent = agents.get(context.agentId)
        const outcome = await subagents.run({
          input: args.prompt,
          ...(typeof args.label === 'string' ? { name: args.label } : {}),
          ...(typeof args.provider === 'string' ? { provider: args.provider } : {}),
          ...(typeof args.systemPrompt === 'string' ? { systemPrompt: args.systemPrompt } : {}),
          ...(parent === undefined ? {} : { parent }),
          signal,
        })
        return JSON.stringify({
          runId: outcome.runId,
          id: outcome.id,
          provider: outcome.provider,
          local: outcome.local,
          stopReason: outcome.stopReason,
          content: outcome.lastAssistantMessage ?? [],
        })
      },
    })
  },
}

export default SubagentTools
