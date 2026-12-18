import { randomUUID } from 'node:crypto'
import { Service, type Context } from '@ejunz/cordis'
import type { ApprovalHandler, ApprovalPolicy, ApprovalRequest } from '../contracts/policy.ts'
import type { ApprovalEventRequest, ApprovalOutcome } from '../bus.ts'
import type { Agent, AgentService } from './agent.ts'
import { scopeTarget } from './scope.ts'
import type {} from './system-prompt.ts'

export interface ApprovalConfig {
  handler?: ApprovalHandler
  /** Default policy for sessions without an `approval/policy` override. */
  policy?: ApprovalPolicy
}

const POLICY_NOTICE_NAMES: Readonly<Record<ApprovalPolicy, string>> = {
  ask: 'ask the user for approval',
  never: 'never ask the user for approval',
}

const APPROVAL_POLICIES: readonly ApprovalPolicy[] = ['ask', 'never']

const NEVER_SENTENCE = 'Approval prompts are disabled in this session: actions that require approval are rejected automatically — do not request sandbox escalation (do not set `sandbox_permissions`).'
const ASK_SENTENCE = 'Approval prompts are enabled in this session: operations that require approval may ask through the configured answerers; without an available answerer, the request fails closed.'

/**
 * Approval service: owns per-session policy, asks the configured handler, and
 * exposes policy switches to the model through an independent user-approval notice.
 */
export class ApprovalService extends Service {
  static inject = ['systemPrompt']

  private readonly handler?: ApprovalHandler
  private readonly defaultPolicy: ApprovalPolicy

  constructor(ctx: Context, config: ApprovalConfig = {}) {
    super(ctx, 'approval')
    this.handler = config.handler
    this.defaultPolicy = config.policy ?? 'ask'
    ctx.systemPrompt.addContext({
      name: 'approval:policy',
      order: 115,
      text: (context) => {
        const agent = context.scope as Agent | undefined
        if (!agent || typeof agent !== 'object' || !('session' in agent)) return ''
        return this.policyOf(agent) === 'never' ? NEVER_SENTENCE : ASK_SENTENCE
      },
    })
  }

  /** The effective policy for one session, from its durable override or the service default. */
  policyOf(agent: Agent): ApprovalPolicy {
    const history = agent.session.history
    for (let index = history.length - 1; index >= 0; index -= 1) {
      const event = history[index]
      if (event?.type === 'approval/policy') return event.policy
    }
    return this.defaultPolicy
  }

  /**
   * Change one agent's approval policy, append the durable override, and inject
   * the independent user-approval notice for the next step.
   */
  async setPolicy(agent: Agent, policy: ApprovalPolicy): Promise<void> {
    if (!APPROVAL_POLICIES.includes(policy)) {
      throw new TypeError('approval policy must be one of "ask" or "never"')
    }
    const previous = this.policyOf(agent)
    if (previous === policy) return
    await agent.session.append({ type: 'approval/policy', at: new Date().toISOString(), policy })
    agent.inject({
      id: randomUUID(),
      role: 'user',
      content: [{
        type: 'text',
        text: `The user changed the approval policy from "${POLICY_NOTICE_NAMES[previous]}" to "${POLICY_NOTICE_NAMES[policy]}".`,
      }],
      source: { kind: 'user-approval' },
    })
  }

  /** Ask the ladder for one tool decision and record the audit pair. */
  async request(input: ApprovalRequest): Promise<ApprovalOutcome> {
    const agents = this.ctx.get('agents') as AgentService | undefined
    const agent = agents?.get(input.agentId)
    const id = randomUUID()
    if (agent !== undefined) {
      await agent.session.append({
        type: 'approval/asked',
        at: new Date().toISOString(),
        id,
        toolName: input.declaration.name,
        ...(input.callId === undefined ? {} : { callId: input.callId }),
        ...(input.reason === undefined ? {} : { reason: input.reason }),
      })
    }
    const effectivePolicy = agent === undefined ? this.defaultPolicy : this.policyOf(agent)
    const request: ApprovalEventRequest = {
      ...input,
      agent,
      toolName: input.declaration.name,
    }
    let outcome: ApprovalOutcome
    if (effectivePolicy === 'never') {
      outcome = 'rejected'
    } else {
      const carrier = scopeTarget(this, agent)
      outcome = await this.ctx.waterfall(
        carrier,
        'approval/request',
        request,
        () => this.ask(request),
      )
    }
    if (agent !== undefined) {
      await agent.session.append({
        type: 'approval/decided',
        at: new Date().toISOString(),
        id,
        outcome,
      })
    }
    return outcome
  }

  private async ask(request: ApprovalEventRequest): Promise<ApprovalOutcome> {
    if (this.handler === undefined) return 'unavailable'
    try {
      return (await this.handler.request(request)) ? 'allowed-once' : 'rejected'
    } catch {
      return 'unavailable'
    }
  }
}

export default ApprovalService

declare module '@ejunz/cordis' {
  interface Context {
    approval: ApprovalService
  }
}
