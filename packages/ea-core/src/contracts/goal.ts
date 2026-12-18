/** Durable goal lifecycle state. */
export type GoalOperation = 'create' | 'edit' | 'pause' | 'resume' | 'complete' | 'block' | 'clear'

export type GoalPhase = 'active' | 'paused' | 'blocked' | 'complete'

export interface GoalRef {
  id: string
  revision: number
}

export interface GoalView {
  id: string
  revision: number
  objective: string
  phase: GoalPhase
  blockedReason?: { code: string; message: string }
  maxGoalRounds: number
  roundsStarted: number
  createdAt: number
  updatedAt: number
  activation: 'armed' | 'disarmed'
}

export interface GoalChanged {
  readonly operation: GoalOperation
  readonly ref: GoalRef
  /** Absent for a clear tombstone. */
  readonly goal?: GoalView
}
