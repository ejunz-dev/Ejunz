import { Service, type Context } from '@ejunz/cordis'
import type {
  CordisInspectQueryRequest,
  CordisInspectQueryResolved,
  DynamicCordisPackage,
  DynamicCordisRequestResolved,
  DynamicCordisRetracted,
  DynamicCordisRunRequest,
} from '../bus.ts'

/** Process-local dynamic plugin registry and activation-request lifecycle. */
export class DynamicCordisRunnerService extends Service {
  static inject = []

  private readonly packages = new Map<string, DynamicCordisPackage>()
  private readonly runRequests = new Map<string, DynamicCordisRunRequest>()

  constructor(ctx: Context) {
    super(ctx, 'dynamicCordisRunner')
  }

  listPackages(): DynamicCordisPackage[] {
    return [...this.packages.values()]
  }

  pendingRuns(): DynamicCordisRunRequest[] {
    return [...this.runRequests.values()]
  }

  /** Announce one exact package activation. */
  publishPackage(pkg: DynamicCordisPackage): void {
    this.packages.set(pkg.pluginRunId, pkg)
    this.ctx.emit('@ejunz/cordis/dynamic-package', pkg)
  }

  /** Withdraw one exact package activation. */
  retractPackage(retracted: DynamicCordisRetracted): boolean {
    const removed = this.packages.delete(retracted.pluginRunId)
    this.ctx.emit('@ejunz/cordis/dynamic-retract', retracted)
    return removed
  }

  /** Ask a Client-bearing activation to run. */
  requestRun(request: DynamicCordisRunRequest): void {
    if (this.runRequests.has(request.requestId)) {
      throw new Error(`dynamic Cordis request "${request.requestId}" is already pending`)
    }
    this.runRequests.set(request.requestId, request)
    this.ctx.emit('@ejunz/cordis/request-run', request)
  }

  /** Settle one pending activation request. */
  resolveRun(resolved: DynamicCordisRequestResolved): boolean {
    const removed = this.runRequests.delete(resolved.requestId)
    this.ctx.emit('@ejunz/cordis/request-run-resolved', resolved)
    return removed
  }
}

/** Client inspect-registry routing service. */
export class CordisInspectRegistryService extends Service {
  static inject = []

  private readonly pending = new Map<string, CordisInspectQueryRequest>()

  constructor(ctx: Context) {
    super(ctx, 'cordisInspect')
  }

  pendingQueries(): CordisInspectQueryRequest[] {
    return [...this.pending.values()]
  }

  /** Ask a Client inspect provider for one live query. */
  requestInspect(request: CordisInspectQueryRequest): void {
    if (this.pending.has(request.requestId)) {
      throw new Error(`Cordis inspect query "${request.requestId}" is already pending`)
    }
    this.pending.set(request.requestId, request)
    this.ctx.emit('@ejunz/cordis/inspect-query', request)
  }

  /** Notify Clients that one inspect query is no longer answerable. */
  resolveInspect(resolved: CordisInspectQueryResolved): boolean {
    const removed = this.pending.delete(resolved.requestId)
    this.ctx.emit('@ejunz/cordis/inspect-query-resolved', resolved)
    return removed
  }
}
