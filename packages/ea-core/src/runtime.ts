import { Context } from '@ejunz/cordis'
import type { KernelEvent } from './contracts/events.ts'
import type { ContentBlock, ToolSource } from './contracts/tool.ts'
import type { Agent, AgentService } from './kernel/agent.ts'
import type { AttachmentService } from './kernel/attachments.ts'
import type { ApprovalService } from './kernel/approval.ts'
import type { CommandsService } from './kernel/commands.ts'
import type { ConnectionService } from './kernel/connection.ts'
import type { CordisInspectRegistryService, DynamicCordisRunnerService } from './kernel/cordis-host.ts'
import type { CredentialsService } from './kernel/credentials.ts'
import type { DomainService } from './kernel/domain.ts'
import type { GoalService } from './kernel/goal.ts'
import type { AgentLoop } from './kernel/agent-loop.ts'
import { EaCoreKernel, type EaCoreConfig } from './kernel/bundle.ts'
import type { LlmService } from './kernel/llm.ts'
import type { SessionService } from './kernel/session.ts'
import type { SessionProjectionService } from './kernel/projection.ts'
import type { SessionQueryService } from './kernel/session-query.ts'
import type { SettingsService } from './kernel/settings.ts'
import type { SpillService } from './kernel/spill.ts'
import type { TelemetryService } from './kernel/telemetry.ts'
import type { SubagentService } from './kernel/subagent.ts'
import type { WorkflowEngine } from './kernel/workflow.ts'
import type { SkillsService } from './kernel/skills.ts'
import type { SystemPromptService } from './kernel/system-prompt.ts'
import type { ToolRegistry } from './kernel/tools.ts'

/** Configuration for one isolated ea-core runtime instance. */
export interface RuntimeOptions extends EaCoreConfig {
  /** Tool sources attached when the runtime starts. */
  tools?: readonly ToolSource[]
}

/**
 * One agent runtime: owns its own Cordis context and mounts the ea-core kernel on it.
 *
 * Consumers that only need the kernel can keep using `EaCoreKernel` directly.
 * This class is the managed runtime host: a caller creates one instance, starts
 * it, and disposes it when done. Each instance has an isolated context.
 */
export class Runtime {
  /** The Cordis context owned by this runtime. */
  readonly ctx: Context

  protected readonly options: RuntimeOptions
  private started = false

  constructor(options: RuntimeOptions) {
    this.options = options
    this.ctx = new Context()
  }

  /** Mount the kernel and attach configured tool sources. Idempotent. */
  async start(): Promise<this> {
    if (this.started) return this
    try {
      await this.mount()
    } catch (error) {
      await this.ctx.fiber.dispose()
      throw error
    }
    this.started = true
    return this
  }

  /**
   * Mount the composition this runtime owns. Subclasses may override this to
   * substitute a bundle that composes the kernel differently.
   */
  protected async mount(): Promise<void> {
    const { tools, ...config } = this.options
    await this.ctx.plugin(EaCoreKernel, config)
    const registry = this.ctx.get('tools') as ToolRegistry | undefined
    if (registry === undefined) {
      throw new Error('ea-core runtime: the tools service is unavailable after starting the kernel')
    }
    for (const source of tools ?? []) registry.attach(source)
  }

  /** Dispose the context and every plugin it owns. Idempotent. */
  async dispose(): Promise<void> {
    if (!this.started) return
    this.started = false
    await this.ctx.fiber.dispose()
  }

  private service<T>(name: string): T {
    const value = this.ctx.get(name) as T | undefined
    if (value === undefined) {
      throw new Error(`ea-core runtime is not started (service "${name}" is unavailable)`)
    }
    return value
  }

  get agents(): AgentService {
    return this.service<AgentService>('agents')
  }

  get agentLoop(): AgentLoop {
    return this.service<AgentLoop>('agentLoop')
  }

  get sessions(): SessionService {
    return this.service<SessionService>('sessions')
  }

  get tools(): ToolRegistry {
    return this.service<ToolRegistry>('tools')
  }

  get prompts(): SystemPromptService {
    return this.service<SystemPromptService>('systemPrompt')
  }

  get sessionProjections(): SessionProjectionService {
    return this.service<SessionProjectionService>('sessionProjections')
  }

  get sessionQuery(): SessionQueryService {
    return this.service<SessionQueryService>('sessionQuery')
  }

  get llm(): LlmService {
    return this.service<LlmService>('llm')
  }

  get approval(): ApprovalService {
    return this.service<ApprovalService>('approval')
  }

  get settings(): SettingsService {
    return this.service<SettingsService>('settings')
  }

  get credentials(): CredentialsService {
    return this.service<CredentialsService>('credentials')
  }

  get storageDomain(): DomainService {
    return this.service<DomainService>('storageDomain')
  }

  get sessionTelemetry(): TelemetryService {
    return this.service<TelemetryService>('sessionTelemetry')
  }

  get commands(): CommandsService {
    return this.service<CommandsService>('commands')
  }

  get skills(): SkillsService {
    return this.service<SkillsService>('skills')
  }

  get goals(): GoalService {
    return this.service<GoalService>('goals')
  }

  get subagents(): SubagentService {
    return this.service<SubagentService>('subagents')
  }

  get workflowEngine(): WorkflowEngine {
    return this.service<WorkflowEngine>('workflowEngine')
  }

  get dynamicCordisRunner(): DynamicCordisRunnerService {
    return this.service<DynamicCordisRunnerService>('dynamicCordisRunner')
  }

  get attachments(): AttachmentService {
    return this.service<AttachmentService>('attachments')
  }

  get spillStore(): SpillService {
    return this.service<SpillService>('spillStore')
  }

  get connections(): ConnectionService {
    return this.service<ConnectionService>('connections')
  }

  get cordisInspect(): CordisInspectRegistryService {
    return this.service<CordisInspectRegistryService>('cordisInspect')
  }

  /** Run one user turn on an existing agent and yield its live events. */
  send(agentId: string, input: string | ContentBlock[], signal?: AbortSignal): AsyncIterable<KernelEvent> {
    const agent: Agent | undefined = this.agents.get(agentId)
    if (agent === undefined) throw new Error(`unknown agent "${agentId}"`)
    return this.agentLoop.run(agent, input, signal)
  }
}
