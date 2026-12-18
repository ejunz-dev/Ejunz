import type { Context } from '@ejunz/cordis'
import type { LlmProvider } from '../contracts/llm.ts'
import type { ApprovalHandler, ApprovalPolicy, ToolPolicy } from '../contracts/policy.ts'
import type { SessionStore } from '../contracts/session.ts'
import { AgentService } from './agent.ts'
import { AttachmentService, type AttachmentStore } from './attachments.ts'
import { CommandsService } from './commands.ts'
import { CordisInspectRegistryService, DynamicCordisRunnerService } from './cordis-host.ts'
import { CredentialsService, type CredentialStore } from './credentials.ts'
import { DomainService, type DomainStore } from './domain.ts'
import { GoalService } from './goal.ts'
import { ApprovalService } from './approval.ts'
import { ConnectionService } from './connection.ts'
import { AgentLoop, type ConfiguredAgent } from './agent-loop.ts'
import { LlmService } from './llm.ts'
import { SessionService } from './session.ts'
import { SessionProjectionService } from './projection.ts'
import { SessionQueryService } from './session-query.ts'
import { SubagentService } from './subagent.ts'
import { WorkflowEngine, type WorkflowEngineConfig } from './workflow.ts'
import { SettingsService, type SettingsStore } from './settings.ts'
import { SpillService, type SpillStore } from './spill.ts'
import { TelemetryService, type TelemetrySink } from './telemetry.ts'
import { SkillsService } from './skills.ts'
import { SystemPromptService } from './system-prompt.ts'
import { TimeContext, type TimeContextConfig } from './time-context.ts'
import { ToolRegistry } from './tools.ts'

/** Configuration for the ea-core Cordis bundle. */
export interface EaCoreConfig {
  /** Model provider. Required: the kernel ships no provider. */
  llm: LlmProvider
  /** Adapter name for the configured provider; defaults to `default`. */
  llmName?: string
  model?: string
  /** Retry attempts for a provider stream that fails before yielding a chunk. */
  llmRetries?: number
  retryDelayMs?: number
  /** Default system prompt for every agent. */
  systemPrompt?: string
  policy?: ToolPolicy
  approval?: ApprovalHandler
  /** Default per-session approval policy; defaults to `ask`. */
  approvalPolicy?: ApprovalPolicy
  store?: SessionStore
  /** Optional stores injected by the host; omitted stores use memory defaults. */
  attachmentsStore?: AttachmentStore
  spillStore?: SpillStore
  settingsStore?: SettingsStore
  credentialStore?: CredentialStore
  domainStore?: DomainStore
  telemetrySink?: TelemetrySink
  maxSteps?: number
  /** Maximum in-flight tool calls when every call in a batch is concurrency-safe. */
  toolConcurrency?: number
  /** Declarative agents created when the kernel starts. */
  agents?: readonly ConfiguredAgent[]
  /** Workflow execution realm; defaults to a worker thread. */
  workflowMode?: WorkflowEngineConfig['mode']
  /** Enable the opt-in time-context producer. */
  timeContext?: boolean | TimeContextConfig
}

export const name = 'ea-core'

/** Mount the kernel services on the caller's Cordis context. */
export async function apply(ctx: Context, config: EaCoreConfig): Promise<void> {
  await ctx.plugin(LlmService, {
    provider: config.llm,
    ...(config.llmName === undefined ? {} : { name: config.llmName }),
    ...(config.model === undefined ? {} : { model: config.model }),
    ...(config.llmRetries === undefined ? {} : { retries: config.llmRetries }),
    ...(config.retryDelayMs === undefined ? {} : { retryDelayMs: config.retryDelayMs }),
  })
  await ctx.plugin(ApprovalService, {
    ...(config.approval === undefined ? {} : { handler: config.approval }),
    ...(config.approvalPolicy === undefined ? {} : { policy: config.approvalPolicy }),
  })
  await ctx.plugin(ToolRegistry, {
    ...(config.policy === undefined ? {} : { policy: config.policy }),
  })
  await ctx.plugin(SessionService, config.store === undefined ? {} : { store: config.store })
  await ctx.plugin(SessionProjectionService)
  await ctx.plugin(SessionQueryService)
  await ctx.plugin(SettingsService, config.settingsStore === undefined ? {} : { store: config.settingsStore })
  await ctx.plugin(CredentialsService, config.credentialStore === undefined ? {} : { store: config.credentialStore })
  await ctx.plugin(DomainService, config.domainStore === undefined ? {} : { store: config.domainStore })
  await ctx.plugin(TelemetryService, config.telemetrySink === undefined ? {} : { sink: config.telemetrySink })
  await ctx.plugin(AttachmentService, config.attachmentsStore === undefined ? {} : { store: config.attachmentsStore })
  await ctx.plugin(SpillService, config.spillStore === undefined ? {} : { store: config.spillStore })
  await ctx.plugin(ConnectionService)
  await ctx.plugin(CommandsService)
  await ctx.plugin(SkillsService)
  await ctx.plugin(GoalService)
  await ctx.plugin(SystemPromptService, {
    ...(config.systemPrompt === undefined ? {} : { base: config.systemPrompt }),
  })
  await ctx.plugin(AgentService)
  await ctx.plugin(AgentLoop, {
    ...(config.maxSteps === undefined ? {} : { maxSteps: config.maxSteps }),
    ...(config.toolConcurrency === undefined ? {} : { toolConcurrency: config.toolConcurrency }),
    ...(config.agents === undefined ? {} : { agents: config.agents }),
  })
  if (config.timeContext !== undefined && config.timeContext !== false) {
    await ctx.plugin(TimeContext, config.timeContext === true ? {} : config.timeContext)
  }
  await ctx.plugin(SubagentService)
  await ctx.plugin(WorkflowEngine, config.workflowMode === undefined ? {} : { mode: config.workflowMode })
  await ctx.plugin(DynamicCordisRunnerService)
  await ctx.plugin(CordisInspectRegistryService)
}

/** The ea-core bundle plugin. */
export const EaCoreKernel = { name, apply }
export default EaCoreKernel
