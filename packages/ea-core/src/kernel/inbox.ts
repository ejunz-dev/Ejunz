import type { UserMessage } from '../bus.ts'

/** Durable inbox boundary a message is queued for. */
export type InboxTarget = 'next-turn' | 'next-step'

/** Observer callbacks for inbox mutations. */
export interface InboxNotifications {
  /** One message entered a queue. */
  inserted(message: UserMessage): void
  /** One message was claimed by an open turn. */
  claimed(message: UserMessage, turn: number): void
  /** One message was removed without running. */
  discarded(message: UserMessage): void
}

/** Two ordered pending-message queues owned by one Agent. */
export class AgentInbox {
  private readonly nextTurn: UserMessage[] = []
  private readonly nextStep: UserMessage[] = []
  private readonly notifications: InboxNotifications

  constructor(notifications: InboxNotifications) {
    this.notifications = notifications
  }

  /** Pending messages that have not been claimed yet. */
  pending(target: InboxTarget): readonly UserMessage[] {
    return [...(target === 'next-turn' ? this.nextTurn : this.nextStep)]
  }

  /** Append one message to a queue. */
  insert(target: InboxTarget, message: UserMessage): void {
    const queue = target === 'next-turn' ? this.nextTurn : this.nextStep
    queue.push(message)
    this.notifications.inserted(message)
  }

  /** Claim every pending message at one boundary, in insertion order. */
  claim(target: InboxTarget, turn: number): UserMessage[] {
    const queue = target === 'next-turn' ? this.nextTurn : this.nextStep
    if (queue.length === 0) return []
    const claimed = queue.splice(0, queue.length)
    for (const message of claimed) this.notifications.claimed(message, turn)
    return claimed
  }

  /** Remove one pending message by identity. */
  discard(target: InboxTarget, message: UserMessage): boolean {
    const queue = target === 'next-turn' ? this.nextTurn : this.nextStep
    const index = queue.indexOf(message)
    if (index < 0) return false
    queue.splice(index, 1)
    this.notifications.discarded(message)
    return true
  }
}
