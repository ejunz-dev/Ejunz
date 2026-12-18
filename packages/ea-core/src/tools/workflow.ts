import type { Context } from '@ejunz/cordis'
import type { ToolDeclaration } from '../contracts/tool.ts'
import type { AgentService } from '../kernel/agent.ts'
import type { WorkflowEngine } from '../kernel/workflow.ts'

const declaration: ToolDeclaration = {
  name: 'workflow',
  description: 'Run a JavaScript workflow with phases, logs, and child agents.',
  parameters: {
    type: 'object',
    properties: {
      script: { type: 'string', description: 'JavaScript workflow body; may use top-level await and return a JSON value.' },
      name: { type: 'string', description: 'Short workflow name.' },
      description: { type: 'string', description: 'One-line workflow description.' },
      args: { type: 'object', description: 'Input exposed to the script as args.' },
      subagentProvider: { type: 'string', description: 'Optional subagent provider override.' },
      maxTotalAgents: { type: 'number', description: 'Optional child-agent budget.' },
    },
    required: ['script', 'name', 'description'],
  },
}

/** Optional model-facing `workflow` tool bundle. */
export const WorkflowTools = {
  name: 'ea-core-tool-workflow',
  inject: ['tools', 'workflowEngine', 'agents'],
  apply(ctx: Context): void {
    ctx.ToolSource({
      async catalog() {
        return [declaration]
      },
      async call(toolName, args, context, signal) {
        if (toolName !== declaration.name) throw new Error(`unknown tool: ${toolName}`)
        if (typeof args.script !== 'string' || args.script.length === 0) {
          throw new Error('script must be a non-empty string')
        }
        if (typeof args.name !== 'string' || args.name.length === 0) {
          throw new Error('name must be a non-empty string')
        }
        if (typeof args.description !== 'string') throw new Error('description must be a string')
        const agents = ctx.get('agents') as AgentService
        const parent = agents.get(context.agentId)
        if (parent === undefined) throw new Error('workflow tool requires a live parent agent')
        const engine = ctx.get('workflowEngine') as WorkflowEngine
        const run = engine.start({
          script: args.script,
          meta: { name: args.name, description: args.description },
          ...(args.args === undefined ? {} : { args: args.args }),
          ...(typeof args.subagentProvider === 'string' ? { subagentProvider: args.subagentProvider } : {}),
          ...(typeof args.maxTotalAgents === 'number' ? { maxTotalAgents: args.maxTotalAgents } : {}),
          parent,
          signal,
        })
        const result = await run.result
        return JSON.stringify({
          stopReason: result.stopReason,
          ...(result.error === undefined ? {} : { error: result.error }),
          value: result.value ?? null,
          agentsStarted: result.agentsStarted,
        })
      },
    })
  },
}

export default WorkflowTools
