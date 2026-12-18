import { Service, type Context } from '@ejunz/cordis'
import type { SessionTelemetryRecord } from '../bus.ts'

export interface TelemetrySink {
  record(record: SessionTelemetryRecord): Promise<void> | void
  recent?(limit?: number): Promise<SessionTelemetryRecord[]> | SessionTelemetryRecord[]
  clear?(): Promise<void> | void
}

/** Default in-memory telemetry sink. */
export class MemoryTelemetrySink implements TelemetrySink {
  private readonly records: SessionTelemetryRecord[] = []

  record(record: SessionTelemetryRecord): void {
    this.records.push(record)
  }

  recent(limit?: number): SessionTelemetryRecord[] {
    if (limit === undefined) return [...this.records]
    return this.records.slice(-Math.max(0, Math.floor(limit)))
  }

  clear(): void {
    this.records.length = 0
  }
}

export interface TelemetryConfig {
  /** Optional durable sink; defaults to the in-memory implementation. */
  sink?: TelemetrySink
}

/** Telemetry service with a transform waterfall and injectable sink. */
export class TelemetryService extends Service {
  static inject = []

  private readonly sink: TelemetrySink

  constructor(ctx: Context, config: TelemetryConfig = {}) {
    super(ctx, 'sessionTelemetry')
    this.sink = config.sink ?? new MemoryTelemetrySink()
  }

  /** Transform one record through listeners and hand the result to the sink. */
  async record(record: SessionTelemetryRecord): Promise<SessionTelemetryRecord> {
    const transformed = this.ctx.waterfall(
      'session-telemetry/record',
      record,
      () => record,
    )
    await this.sink.record(transformed)
    return transformed
  }

  /** Retained records when the configured sink supports reads. */
  async recent(limit?: number): Promise<SessionTelemetryRecord[]> {
    if (this.sink.recent === undefined) return []
    return await this.sink.recent(limit)
  }

  /** Drop retained records when the configured sink supports clearing. */
  async clear(): Promise<void> {
    await this.sink.clear?.()
  }
}

export default TelemetryService

declare module '@ejunz/cordis' {
  interface Context {
    sessionTelemetry: TelemetryService
  }
}
