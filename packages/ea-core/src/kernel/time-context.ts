import { randomUUID } from 'node:crypto'
import type { Context } from '@ejunz/cordis'
import type { PreStepDecision, UserMessage } from '../bus.ts'

/** Configuration for the time-context producer. */
export interface TimeContextConfig {
  /** Minimum elapsed time between durable readings. Defaults to 10 minutes; 0 reads every step. */
  refreshIntervalMs?: number
  /** Optional IANA time zone; defaults to the process time zone. */
  timeZone?: string
}

const name = 'time-context'

const DEFAULT_REFRESH_INTERVAL_MS = 600_000

function millisecondsSince(timestamp: string | undefined): number | undefined {
  if (timestamp === undefined) return undefined
  const value = Date.parse(timestamp)
  return Number.isFinite(value) ? value : undefined
}

function formatDuration(milliseconds: number): string {
  const seconds = Math.max(0, Math.round(milliseconds / 1000))
  const minutes = Math.floor(seconds / 60)
  const remainder = seconds % 60
  return minutes > 0 ? `${minutes}m ${remainder}s` : `${remainder}s`
}

function isTimeContextEvent(event: { type: string; source?: unknown }): boolean {
  return event.type === 'user/message'
    && !!event.source
    && typeof event.source === 'object'
    && (event.source as { kind?: unknown }).kind === name
}

/** Mount the time-context producer. Each eligible step appends one durable time reading. */
async function apply(ctx: Context, config: TimeContextConfig = {}): Promise<void> {
  const refreshIntervalMs = config.refreshIntervalMs ?? DEFAULT_REFRESH_INTERVAL_MS
  if (!Number.isSafeInteger(refreshIntervalMs) || refreshIntervalMs < 0) {
    throw new TypeError('time-context: refreshIntervalMs must be a non-negative safe integer')
  }
  let formatter: Intl.DateTimeFormat
  try {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: config.timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
      timeZoneName: 'shortOffset',
    })
  } catch (error) {
    const message = config.timeZone === undefined
      ? 'time-context: failed to resolve the system time zone'
      : `time-context: invalid IANA timeZone ${JSON.stringify(config.timeZone)}`
    throw new Error(message, { cause: error })
  }
  const timeZone = formatter.resolvedOptions().timeZone

  ctx.on('agent/pre-step', async ({ agent, turn, step, signal }, next): Promise<PreStepDecision> => {
    const decision = await next()
    if (decision.kind === 'reject' || signal.aborted) return decision
    const now = Date.now()
    const history = agent.session.history
    const lastInjection = [...history].reverse().find((event) => isTimeContextEvent(event))
    const lastInjectionTime = millisecondsSince(lastInjection?.at)
    if (refreshIntervalMs > 0 && lastInjectionTime !== undefined && now - lastInjectionTime < refreshIntervalMs) {
      return decision
    }
    const previous = [...history].reverse().find((event) => (
      (event.type === 'user/message' || event.type === 'assistant/message' || event.type === 'tool/result')
      && !isTimeContextEvent(event)
    ))
    const previousTime = millisecondsSince(previous?.at)
    const timestamp = formatter.format(new Date(now))
    const elapsed = previousTime === undefined ? 'unavailable' : formatDuration(now - previousTime)
    const text = `Time sampled while preparing turn ${turn}, step ${step}: ${timestamp}\n`
      + `Process time zone: ${timeZone}\n`
      + `Elapsed since the preceding model-visible message: ${elapsed}.`
    const message: UserMessage = {
      id: randomUUID(),
      role: 'user',
      content: [{ type: 'text', text }],
      source: { kind: name, form: 'snapshot', sections: [{ name, text }] },
    }
    return { ...decision, messages: [...decision.messages, message] }
  })
}

export const TimeContext = { name, apply }
export default TimeContext
