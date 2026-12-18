import { Service, type Context } from '@ejunz/cordis'
import type { LlmChunk, LlmProvider, LlmRequest } from '../contracts/llm.ts'
import type {} from '../bus.ts'

export interface LlmConfig {
  provider: LlmProvider
  /** Adapter name for the configured provider. */
  name?: string
  model?: string
  /** Retry attempts when a stream fails before yielding its first chunk. */
  retries?: number
  /** Fixed delay between retry attempts in milliseconds. */
  retryDelayMs?: number
}

export interface LlmRegisterOptions {
  models?: readonly string[]
}

export interface LlmProviderInfo {
  name: string
  models: readonly string[]
  default: boolean
}

interface Adapter {
  provider: LlmProvider
  models: readonly string[]
}

function delay(ms: number, signal: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = (): void => {
      clearTimeout(timer)
      reject(signal.reason ?? new Error('LLM retry aborted'))
    }
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

/** Kernel-side LLM service: provider registry, default model, streaming, basic retries. */
export class LlmService extends Service {
  static inject = []

  private readonly adapters = new Map<string, Adapter>()
  private readonly defaultName: string
  private readonly model?: string
  private readonly retries: number
  private readonly retryDelayMs: number

  constructor(ctx: Context, config: LlmConfig) {
    super(ctx, 'llm')
    this.defaultName = config.name ?? 'default'
    this.model = config.model
    this.retries = Math.max(0, Math.floor(config.retries ?? 0))
    this.retryDelayMs = Math.max(0, config.retryDelayMs ?? 0)
    this.adapters.set(this.defaultName, { provider: config.provider, models: [] })
  }

  /** Register or replace one named adapter. Returns its disposer. */
  register(name: string, provider: LlmProvider, options: LlmRegisterOptions = {}): () => void {
    if (name.length === 0) throw new Error('LLM adapter name must be a non-empty string')
    if (this.adapters.has(name)) throw new Error(`LLM adapter "${name}" is already registered`)
    const adapter: Adapter = { provider, models: options.models ?? [] }
    this.adapters.set(name, adapter)
    this.ctx.emit('llm/adapters-updated')
    return () => {
      if (this.adapters.get(name) === adapter) {
        this.adapters.delete(name)
        this.ctx.emit('llm/adapters-updated')
      }
    }
  }

  /** Name of the adapter configured at startup. */
  defaultProviderName(): string {
    return this.defaultName
  }

  /** Configured default model, if any. */
  defaultModel(): string | undefined {
    return this.model
  }

  /** Adapter names currently resolvable by `stream`. */
  listProviders(): LlmProviderInfo[] {
    return [...this.adapters.entries()].map(([name, adapter]) => ({
      name,
      models: adapter.models,
      default: name === this.defaultName,
    }))
  }

  private providerFor(request: LlmRequest): LlmProvider {
    const name = request.provider ?? this.defaultName
    const adapter = this.adapters.get(name)
    if (adapter === undefined) throw new Error(`unknown LLM adapter "${name}"`)
    return adapter.provider
  }

  stream(request: LlmRequest, signal: AbortSignal): AsyncIterable<LlmChunk> {
    const provider = this.providerFor(request)
    const model = request.model ?? this.model
    const resolved = model === undefined ? request : { ...request, model }
    return this.streamWithRetries(provider, resolved, signal)
  }

  private async *streamWithRetries(
    provider: LlmProvider,
    request: LlmRequest,
    signal: AbortSignal,
  ): AsyncIterable<LlmChunk> {
    let attempt = 0
    while (true) {
      signal.throwIfAborted()
      let yielded = false
      try {
        const stream = this.ctx.waterfall(
          'llm/stream',
          request,
          signal,
          () => provider.stream(request, signal),
        )
        for await (const chunk of stream) {
          yielded = true
          yield chunk
        }
        return
      } catch (error) {
        if (signal.aborted || yielded || attempt >= this.retries) throw error
        attempt += 1
        await delay(this.retryDelayMs, signal)
      }
    }
  }
}

export default LlmService


declare module '@ejunz/cordis' {
  interface Context {
    llm: LlmService
  }
}
