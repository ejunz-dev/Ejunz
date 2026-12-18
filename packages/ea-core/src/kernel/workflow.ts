import { createContext, Script } from 'node:vm'
import { Worker } from 'node:worker_threads'
import { Service, type Context } from '@ejunz/cordis'
import type {
  WorkflowAgentEndInfo,
  WorkflowAgentInfo,
  WorkflowAgentOutcome,
  WorkflowMeta,
  WorkflowResultInfo,
  WorkflowRunInfo,
  WorkflowStopReason,
} from '../bus.ts'
import type { Agent } from './agent.ts'
import type { SubagentService, SubagentRunOutcome } from './subagent.ts'

export interface WorkflowStartRequest {
  script: string
  meta: WorkflowMeta
  args?: unknown
  subagentProvider?: string
  maxTotalAgents?: number
  parent: Agent
  signal?: AbortSignal
}

export interface WorkflowResult {
  value: unknown
  stopReason: WorkflowStopReason
  error?: string
  agentsStarted: number
}

export interface WorkflowRun {
  readonly id: string
  readonly meta: WorkflowMeta
  readonly result: Promise<WorkflowResult>
  cancel(reason?: string): void
  dispose(): Promise<void>
}

export interface WorkflowEngineConfig {
  /** Execution realm: a worker thread (default) or the current process's VM. */
  mode?: 'in-process' | 'worker'
}

interface RunState {
  cancelled: boolean
  cancelReason?: string
  controller: AbortController
  started: number
  phase?: string
}

interface Hooks {
  agent(prompt: unknown, opts?: { label?: unknown; phase?: unknown; provider?: unknown }): Promise<SubagentRunOutcome>
  phase(title: unknown): void
  log(message: unknown): void
}

interface WorkerMessage {
  type?: string
  id?: number
  title?: unknown
  message?: unknown
  prompt?: unknown
  opts?: unknown
  ok?: boolean
  value?: unknown
  error?: string
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message || error.name : String(error)
}

/** Workflow scripts with phases, logs, child agents, and a worker/VM execution realm. */
export class WorkflowEngine extends Service {
  static inject = ['subagents']

  private readonly mode: 'in-process' | 'worker'

  constructor(ctx: Context, config: WorkflowEngineConfig = {}) {
    super(ctx, 'workflowEngine')
    this.mode = config.mode ?? 'worker'
  }

  private get subagents(): SubagentService {
    return this.ctx.get('subagents') as SubagentService
  }

  /**
   * Start one workflow run. The script body is compiled before `workflow/start`
   * and then executes in the configured realm with `agent`, `parallel`,
   * `pipeline`, `phase`, `log`, and `args` globals.
   */
  start(request: WorkflowStartRequest): WorkflowRun {
    if (typeof request.meta?.name !== 'string' || request.meta.name.length === 0) {
      throw new Error('workflow meta.name must be a non-empty string')
    }
    if (typeof request.meta.description !== 'string') {
      throw new Error('workflow meta.description must be a string')
    }
    if (typeof request.script !== 'string') throw new Error('workflow script must be a string')
    let compiled: Script
    try {
      compiled = new Script(`(async () => {\n${request.script}\n})()`, {
        filename: `workflow:${request.meta.name}`,
      })
    } catch (error) {
      throw new Error(`workflow script does not parse: ${errorMessage(error)}`)
    }

    const id = globalThis.crypto.randomUUID()
    const info: WorkflowRunInfo = { id, meta: request.meta }
    const controller = new AbortController()
    const state: RunState = { cancelled: false, controller, started: 0 }
    const onAbort = (): void => controller.abort(request.signal?.reason)
    if (request.signal?.aborted) controller.abort(request.signal.reason)
    else request.signal?.addEventListener('abort', onAbort, { once: true })

    let resolveResult!: (result: WorkflowResult) => void
    const result = new Promise<WorkflowResult>((resolve) => {
      resolveResult = resolve
    })
    const run: WorkflowRun = {
      id,
      meta: request.meta,
      result,
      cancel: (reason = 'cancelled') => {
        if (state.cancelled) return
        state.cancelled = true
        state.cancelReason = reason
        controller.abort(new Error(`workflow run cancelled: ${reason}`))
      },
      dispose: async () => {
        run.cancel()
        await result
        request.signal?.removeEventListener('abort', onAbort)
      },
    }

    this.ctx.emit('workflow/start', info)
    void this.execute(compiled, info, request, state).then((value) => {
      request.signal?.removeEventListener('abort', onAbort)
      resolveResult(value)
    })
    return run
  }

  private createHooks(info: WorkflowRunInfo, request: WorkflowStartRequest, state: RunState): Hooks {
    const maxAgents = Math.max(1, Math.floor(request.maxTotalAgents ?? 1000))
    return {
      phase: (title: unknown): void => {
        if (state.cancelled) throw new Error(`workflow run cancelled: ${state.cancelReason ?? 'cancelled'}`)
        if (typeof title !== 'string' || title.length === 0) {
          throw new Error('phase() requires a non-empty title string')
        }
        state.phase = title
        this.ctx.emit('workflow/phase', info, title)
      },
      log: (message: unknown): void => {
        if (state.cancelled) throw new Error(`workflow run cancelled: ${state.cancelReason ?? 'cancelled'}`)
        this.ctx.emit('workflow/log', info, String(message))
      },
      agent: async (
        prompt: unknown,
        opts?: { label?: unknown; phase?: unknown; provider?: unknown },
      ): Promise<SubagentRunOutcome> => {
        if (state.cancelled) throw new Error(`workflow run cancelled: ${state.cancelReason ?? 'cancelled'}`)
        if (typeof prompt !== 'string' || prompt.length === 0) {
          throw new Error('agent() requires a non-empty prompt string')
        }
        if (state.started >= maxAgents) {
          throw new Error(`workflow agent budget exhausted (${maxAgents})`)
        }
        state.started += 1
        const seq = state.started
        const label = typeof opts?.label === 'string' && opts.label.length > 0
          ? opts.label
          : prompt.split(/\r?\n/)[0]!.slice(0, 48)
        const agentPhase = typeof opts?.phase === 'string' ? opts.phase : state.phase
        const provider = typeof opts?.provider === 'string'
          ? opts.provider
          : request.subagentProvider
        let started: WorkflowAgentInfo | undefined
        try {
          const outcome = await this.subagents.run({
            input: prompt,
            name: label,
            parent: request.parent,
            signal: state.controller.signal,
            ...(provider === undefined ? {} : { provider }),
            onStarted: (runInfo) => {
              started = {
                seq,
                label,
                ...(agentPhase === undefined ? {} : { phase: agentPhase }),
                childId: runInfo.id,
              }
              this.ctx.emit('workflow/agent-start', info, started)
            },
          })
          if (started !== undefined) {
            const outcomeName: WorkflowAgentOutcome = state.cancelled || outcome.stopReason === 'aborted'
              ? 'cancelled'
              : outcome.stopReason === 'error' ? 'failed' : 'completed'
            this.ctx.emit('workflow/agent-end', info, { ...started, outcome: outcomeName })
          }
          return outcome
        } catch (error) {
          if (started !== undefined) {
            this.ctx.emit('workflow/agent-end', info, {
              ...started,
              outcome: state.cancelled ? 'cancelled' : 'failed',
            })
          }
          throw error
        }
      },
    }
  }

  private async execute(
    compiled: Script,
    info: WorkflowRunInfo,
    request: WorkflowStartRequest,
    state: RunState,
  ): Promise<WorkflowResult> {
    return this.mode === 'worker'
      ? await this.executeWorker(info, request, state)
      : await this.executeInProcess(compiled, info, request, state)
  }

  private async executeInProcess(
    compiled: Script,
    info: WorkflowRunInfo,
    request: WorkflowStartRequest,
    state: RunState,
  ): Promise<WorkflowResult> {
    const hooks = this.createHooks(info, request, state)
    const throwIfCancelled = (): void => {
      if (state.cancelled) throw new Error(`workflow run cancelled: ${state.cancelReason ?? 'cancelled'}`)
    }
    const parallel = async (thunks: unknown): Promise<unknown[]> => {
      throwIfCancelled()
      if (!Array.isArray(thunks)) throw new Error('parallel() requires an array of functions')
      for (const thunk of thunks) {
        if (typeof thunk !== 'function') throw new Error('parallel() entries must be functions')
      }
      return await Promise.all(thunks.map((thunk: () => unknown) => Promise.resolve().then(() => thunk())))
    }
    const pipeline = async (items: unknown, ...stages: unknown[]): Promise<unknown[]> => {
      throwIfCancelled()
      if (!Array.isArray(items)) throw new Error('pipeline() requires an array of items')
      for (const stage of stages) {
        if (typeof stage !== 'function') throw new Error('pipeline() stages must be functions')
      }
      const results: unknown[] = []
      for (let index = 0; index < items.length; index += 1) {
        throwIfCancelled()
        let value = items[index]
        for (const stage of stages) {
          value = await (stage as (value: unknown, item: unknown, index: number) => unknown)(value, items[index], index)
          throwIfCancelled()
        }
        results.push(value)
      }
      return results
    }
    const context = createContext({
      ...hooks,
      parallel,
      pipeline,
      args: request.args,
      setTimeout,
      clearTimeout,
      Promise,
      JSON,
    })

    try {
      throwIfCancelled()
      const raw = await (compiled.runInContext(context) as Promise<unknown>)
      throwIfCancelled()
      const result: WorkflowResult = {
        value: raw === undefined ? null : structuredClone(raw),
        stopReason: 'completed',
        agentsStarted: state.started,
      }
      this.ctx.emit('workflow/end', info, { stopReason: 'completed', agentsStarted: state.started })
      return result
    } catch (error) {
      const stopReason: WorkflowStopReason = state.cancelled ? 'cancelled' : 'error'
      const message = errorMessage(error)
      const result: WorkflowResult = {
        value: null,
        stopReason,
        error: message,
        agentsStarted: state.started,
      }
      this.ctx.emit('workflow/end', info, { stopReason, error: message, agentsStarted: state.started })
      return result
    }
  }

  private async executeWorker(
    info: WorkflowRunInfo,
    request: WorkflowStartRequest,
    state: RunState,
  ): Promise<WorkflowResult> {
    const hooks = this.createHooks(info, request, state)
    const worker = new Worker(new URL('./workflow-worker.js', import.meta.url), {
      workerData: { script: request.script, args: request.args },
    })
    return await new Promise<WorkflowResult>((resolve) => {
      let settled = false
      const finish = (result: WorkflowResult, endInfo: WorkflowResultInfo): void => {
        if (settled) return
        settled = true
        state.controller.signal.removeEventListener('abort', onAbort)
        void worker.terminate()
        this.ctx.emit('workflow/end', info, endInfo)
        resolve(result)
      }
      const fail = (stopReason: WorkflowStopReason, error?: string): void => {
        const result: WorkflowResult = {
          value: null,
          stopReason,
          ...(error === undefined ? {} : { error }),
          agentsStarted: state.started,
        }
        finish(result, {
          stopReason,
          ...(error === undefined ? {} : { error }),
          agentsStarted: state.started,
        })
      }
      const onAbort = (): void => {
        fail('cancelled', `workflow run cancelled: ${state.cancelReason ?? 'cancelled'}`)
      }
      state.controller.signal.addEventListener('abort', onAbort, { once: true })
      worker.on('message', (raw: unknown) => {
        const message = raw as WorkerMessage
        if (message.type === 'result') {
          if (message.ok === true) {
            const result: WorkflowResult = {
              value: message.value,
              stopReason: 'completed',
              agentsStarted: state.started,
            }
            finish(result, { stopReason: 'completed', agentsStarted: state.started })
          } else {
            fail('error', message.error ?? 'workflow failed')
          }
          return
        }
        if (message.type === 'phase') {
          try {
            hooks.phase(message.title)
            worker.postMessage({ type: 'response', id: message.id, ok: true })
          } catch (error) {
            worker.postMessage({ type: 'response', id: message.id, ok: false, error: errorMessage(error) })
          }
          return
        }
        if (message.type === 'log') {
          try {
            hooks.log(message.message)
            worker.postMessage({ type: 'response', id: message.id, ok: true })
          } catch (error) {
            worker.postMessage({ type: 'response', id: message.id, ok: false, error: errorMessage(error) })
          }
          return
        }
        if (message.type === 'agent') {
          void hooks.agent(message.prompt, message.opts as { label?: unknown; phase?: unknown; provider?: unknown } | undefined)
            .then((value) => worker.postMessage({ type: 'response', id: message.id, ok: true, value }))
            .catch((error: unknown) => worker.postMessage({
              type: 'response',
              id: message.id,
              ok: false,
              error: errorMessage(error),
            }))
        }
      })
      worker.on('error', (error) => {
        fail(state.cancelled ? 'cancelled' : 'error', errorMessage(error))
      })
      worker.on('exit', (code) => {
        if (settled) return
        if (state.cancelled) {
          fail('cancelled', `workflow run cancelled: ${state.cancelReason ?? 'cancelled'}`)
          return
        }
        fail('error', code === 0 ? 'workflow worker exited without a result' : `workflow worker exited with code ${code}`)
      })
      if (state.cancelled) onAbort()
    })
  }
}

export default WorkflowEngine

declare module '@ejunz/cordis' {
  interface Context {
    workflowEngine: WorkflowEngine
  }
}
