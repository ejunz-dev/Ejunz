# @ejunz/ea-core

Agent kernel: mechanism and extension contracts.

## Layout

```
src/
  contracts/            # public extension contracts
    tool.ts             # ToolDeclaration, ToolSource, ToolResult
    llm.ts              # LlmProvider, LlmRequest, LlmChunk
    session.ts          # SessionStore, SessionEvent
    agent.ts            # AgentDriver, AgentTurnInput
    policy.ts           # ToolPolicy, ApprovalHandler
    events.ts           # KernelEvent
  runtime.ts            # Runtime: owns one Context, starts/disposes the kernel
  bus.ts                # Cordis event map (EventMap) for kernel events
  kernel/               # kernel implementation
    bundle.ts           # EaCoreKernel: Cordis bundle plugin
    scope.ts            # scoped registration and event routing
    session.ts          # append-only session log, turn/step records, flush
    projection.ts       # registered event-derived session projections
    session-query.ts    # live/stored session listing and history paging
    approval.ts         # approval service and approval/request waterfall
    settings.ts         # settings namespaces and document revisions
    credentials.ts      # credential references and change events
    commands.ts         # command registry notifications
    skills.ts           # skill registry notifications
    goal.ts             # durable per-session goals, session events, and goal/changed
    telemetry.ts        # session telemetry transform and in-memory sink
    domain.ts           # domain/table/key storage and change events
    subagent.ts         # subagent provider registry and run lifecycle
    workflow.ts         # workflow engine, lifecycle events, worker/VM execution
    workflow-worker.js  # worker-thread workflow script realm
    cordis-host.ts      # dynamic Cordis package/run and inspect-query routing
    attachments.ts      # in-memory image attachment store
    spill.ts            # in-memory text spill store
    connection.ts       # connection generation and connection/reset
    system-prompt.ts    # prompt assembly, contexts, variables, waterfall
    tools.ts            # tool registry, validation, policy, timeout, normalization
    inbox.ts            # per-agent next-turn/next-step message queues
    tool-validate.ts    # JSON Schema argument validation
    agent.ts            # agent handle, inbox, lifecycle, registry
    agent-loop.ts       # default driver and turn/step lifecycle
    llm.ts              # LLM adapter registry, streaming, retries
    index.ts            # kernel barrel
  tools/              # optional model-facing agent tools
    index.ts          # SubagentTools and WorkflowTools bundles
    subagent.ts       # `subagent` tool
    workflow.ts       # `workflow` tool
```

The kernel is built on Cordis: each kernel module is a Cordis `Service`. The
consumer owns the `Context`; `EaCoreKernel` is a bundle plugin that mounts the
services on it. `src/vendor/` holds the vendored Cordis packages
(`@ejunz/cordis`, `@ejunz/schemastery`, plugins).

## Usage

```ts
import { Context } from '@ejunz/cordis'
import { EaCoreKernel } from '@ejunz/ea-core'

const ctx = new Context()
await ctx.plugin(EaCoreKernel, {
  llm: myProvider,                 // LlmProvider
  systemPrompt: 'You are helpful.',
})

const agent = await ctx.agents.create()
for await (const event of ctx.agentLoop.run(agent, 'hello')) {
  console.log(event)
}
```

With no tools registered or attached, this is a plain chat agent.

## Runtime

For consumers that want a managed runtime without assembling a `Context`
themselves, `Runtime` owns one isolated context and starts the kernel on it:

```ts
import { Runtime } from '@ejunz/ea-core'

const runtime = new Runtime({
  llm: myProvider,
  systemPrompt: 'You are helpful.',
})
await runtime.start()

const agent = await runtime.agents.create()
for await (const event of runtime.send(agent.id, 'hello')) {
  console.log(event)
}

await runtime.dispose()
```

Each `Runtime` instance gets its own `Context` (`runtime.ctx`), so multiple
runtimes stay isolated. Consumers that already own a Cordis context can keep
using `EaCoreKernel` directly.

## Tools

`ToolsService` mixes `ctx.ToolSource` onto the context:

```ts
// dynamic / remote / host-provided tool source
ctx.ToolSource({
  async catalog() { return [/* ToolDeclaration[] */] },
  async call(name, args, context, signal) { /* return ToolReturn */ },
})
```

For a single in-process tool, use the service method directly:

```ts
ctx.tools.register(
  {
    name: 'echo',
    description: 'Echo text.',
    parameters: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
  },
  async (args) => `echo:${args.text}`,
)
```

Inside another Cordis plugin, declare `inject: ['tools']` to use `ctx.ToolSource`
(or read the service with `ctx.get('tools')`).

## Events

`bus.ts` declares the kernel's Cordis event map:

| Event | Mode | Fired by |
| --- | --- | --- |
| `agent/created` | emit | `AgentService` |
| `agent/disposed` | emit | `AgentService` |
| `agent/error` | emit | `AgentLoop` catch |
| `agent/pre-step` | waterfall | `AgentLoop` before each model step |
| `agent/session-start` | emit | `AgentService` after Agent creation |
| `agent/request` | waterfall | `AgentLoop` before a model request |
| `agent/request-error` | waterfall | `AgentLoop` after a failed request or stream |
| `agent/turn-stopping` | serial | `AgentLoop` before a turn closes |
| `agent-loop/config-start-failed` | emit | `AgentLoop` declarative startup catch |
| `agent/status` | emit | `AgentLoop` running/idle transitions |
| `agent/inbox/inserted` / `claimed` / `discarded` | emit | `AgentInbox` |
| `turn/start` / `turn/end` | emit | `AgentLoop` |
| `session/created` | emit | `SessionService` after create/open |
| `session/disposed` | emit | `SessionService.remove` |
| `session/event` | emit | `Session.append` after persisting |
| `session/flush` | parallel | `Session.flush` / `SessionService.flush` |
| `system-prompt/assemble` | waterfall | `SystemPromptService.assemble` |
| `system-prompt/change` | emit | `SystemPromptService` add/remove/change |
| `llm/adapters-updated` | emit | `LlmService` register/dispose |
| `llm/stream` | waterfall | `LlmService.stream` around provider streaming |
| `tools/pre-execute` | waterfall | `ToolRegistry` before policy/dispatch |
| `tools/execute` | waterfall | `ToolRegistry` around tool dispatch |
| `tools/post-execute` | waterfall | `ToolRegistry` after normalization |
| `tools/result` | emit | `ToolRegistry` with the final result |
| `tools/change` | emit | `ToolRegistry` register/attach/dispose |
| `approval/request` | waterfall | `ApprovalService.request` |
| `settings/updated` / `settings/document-updated` | emit | `SettingsService.set/remove` |
| `credentials/updated` | emit | `CredentialsService.set/unset` |
| `commands/change` | emit | `CommandsService.register/dispose` |
| `skills/change` | emit | `SkillsService.register/dispose` |
| `goal/changed` | emit | `GoalService` mutations |
| `session-telemetry/record` | waterfall | `TelemetryService.record` |
| `domain/changed` | emit | `DomainService.put/delete` |
| `fs/write-intent` | waterfall | `FsService.writeText` |
| `fs/edit-intent` | waterfall | `FsService.editText` |
| `fs/observed` | emit | `FsService` write/edit/delete |
| `subagent/provider-added` / `subagent/provider-removed` | emit | `SubagentService.register/dispose` |
| `subagent/start` / `subagent/end` | emit | `SubagentService.run` |
| `workflow/start` / `workflow/end` | emit | `WorkflowEngine.start/execute` |
| `workflow/phase` / `workflow/log` | emit | workflow script `phase()` / `log()` |
| `workflow/agent-start` / `workflow/agent-end` | emit | workflow script `agent()` |
| `@ejunz/cordis/request-run` / `@ejunz/cordis/request-run-resolved` | emit | `DynamicCordisRunnerService` |
| `@ejunz/cordis/dynamic-package` / `@ejunz/cordis/dynamic-retract` | emit | `DynamicCordisRunnerService` |
| `@ejunz/cordis/inspect-query` / `@ejunz/cordis/inspect-query-resolved` | emit | `CordisInspectRegistryService` |
| `connection/reset` | emit | `ConnectionService.reset` |

`tools/pre-execute` listeners receive the pending `ToolExecutionEvent` and a
`next()` that returns the kernel's built-in policy verdict:

```ts
ctx.on('tools/pre-execute', async (exec, next) => {
  if (exec.name === 'bash' && !allowed(exec.arguments)) {
    return { kind: 'deny', reason: 'bash is not allowed here' }
  }
  return await next()
})
```

`tools/execute` wraps dispatch; `tools/post-execute` accepts or replaces the
normalized `ToolResult`; `llm/stream` wraps the provider's `AsyncIterable`:

```ts
ctx.on('llm/stream', (request, signal, next) => {
  return next() // or return a wrapped AsyncIterable<LlmChunk>
})
```

All events declared in `bus.ts` now have producers in the kernel or the
harness; subscriptions and payload types are available for every one of them.

## Attachments, spill, and connections

`ctx.attachments` stores image payloads in memory and returns opaque references;
`ctx.spillStore` persists oversized text artifacts by session and returns a
locator plus retrieval hint. Both are in-memory defaults behind replaceable
service surfaces. `ctx.connections` tracks a connection generation and emits
`connection/reset` when a new generation is established.

## Subagents

`ctx.subagents` registers `SubagentProviderHandler` implementations and starts
child runs through `run(request)`. The default `in-process` provider creates a
child Agent and drives it through the AgentLoop, summarizing its text output as
`lastAssistantMessage`. The service emits `subagent/provider-added`,
`subagent/provider-removed`, `subagent/start`, and `subagent/end`; a failed run
still publishes a terminal `subagent/end` with `stopReason: 'error'`.

## Dynamic Cordis host

`ctx.dynamicCordisRunner` tracks pending activation requests and published
dynamic packages, emitting `@ejunz/cordis/request-run`,
`@ejunz/cordis/request-run-resolved`, `@ejunz/cordis/dynamic-package`, and
`@ejunz/cordis/dynamic-retract`. `ctx.cordisInspect` routes live inspect queries
through `@ejunz/cordis/inspect-query` and
`@ejunz/cordis/inspect-query-resolved`. Duplicate pending request ids fail
loudly.

## Workflows

`ctx.workflowEngine.start(request)` validates the meta block, compiles the
JavaScript body, emits `workflow/start`, and returns a `WorkflowRun` with a
`result` promise, `cancel()`, and `dispose()`. The body runs inside a `node:vm`
context with `agent`, `parallel`, `pipeline`, `phase`, `log`, and `args`
globals. `agent(prompt, options)` delegates to `ctx.subagents` and emits the
paired `workflow/agent-start` / `workflow/agent-end` events; phase and log calls
emit their own progress events. Completion, error, and cancellation settle into
`WorkflowResult` and `workflow/end`.

By default the script realm runs in a worker thread (`workflow-worker.js`);
phase, log, and agent hooks cross to the host over worker messages. Cancellation
terminates that worker. `EaCoreConfig.workflowMode: 'in-process'` selects the
host VM realm instead. The engine still has no bounded synchronous timeout or
event-loop termination grace comparable to the old worker engine.

## Telemetry and domain storage

`ctx.sessionTelemetry.record(record)` runs the synchronous
`session-telemetry/record` waterfall and retains the transformed record.
`recent(limit?)` and `clear()` expose and reset the in-memory sink.

`ctx.storageDomain` stores `domain`/`table`/`key` records in memory. `put` and
`delete` emit `domain/changed` after the mutation; `get`, `entries`, and `clear`
read or remove records.

## Settings, credentials, commands, skills, goals

`ctx.settings` stores namespaced values. Every `set`/`remove` advances the
namespace document revision and emits `settings/document-updated`; the resolved
`settings/updated` event fires only when the value actually changes.
`ctx.credentials` stores named credential references and emits
`credentials/updated` on committed changes.

`ctx.commands` and `ctx.skills` are in-memory registries whose registrations
return disposers and emit `commands/change` / `skills/change`. `ctx.goals`
owns per-session goal state, exposes create/edit/pause/resume/block/complete/
clear operations, and emits scoped `goal/changed` events. Each mutation first
appends a `goal/change` session event, so a Session reopened from the durable
store restores its current goal through those events.

## Session log

`Session` records `user/message`, `assistant/message`, `tool/call`, `tool/result`,
`turn/start`, `turn/end`, `step/start`, `step/end`, `system/message`,
`request/header`, and `goal/change` events.
`Session.flush()`
runs the optional `SessionStore.flush()` checkpoint and then emits
`session/flush` through `ctx.parallel`; `SessionService.flush(id)` is the
service-level entry point. `toLlmMessages()` derives model history from message
and tool-result records while ignoring lifecycle-only records.

## Session projections and query

`ctx.sessionProjections` registers named `SessionProjection<T>` objects. A
projection supplies `initial()` and `apply(state, event)`; `snapshot(session,
name)` folds the current log and `snapshotAll(session)` folds every registered
projection. Registration returns a disposer and duplicate names fail.

`ctx.sessionQuery` exposes live sessions, durable session ids, and paginated
history. `list()` merges live summaries with ids returned by
`SessionStore.list()`, while `history(id, { offset, limit })` reads from memory
or the durable store without opening the session. `SessionStore.list?()` is
optional, so stores that cannot enumerate sessions simply contribute no durable
ids.

## Declarative agents

`EaCoreKernel` accepts declarative agent entries:

```ts
await ctx.plugin(EaCoreKernel, {
  llm,
  agents: [
    { id: 'configured', sessionId: 'configured-session', name: 'Configured', model: 'model-id' },
  ],
})
```

`AgentLoop` validates duplicate ids and session identities at load, then creates
the declared agents during service initialization. An agent that fails to start
(restore, load, or duplicate agent identity) emits
`agent-loop/config-start-failed` with its resolved `sessionId` and the error;
the failure is contained so later configured entries still start.

## Agent inbox and status

Every Agent owns an `AgentInbox` with `next-turn` and `next-step` queues.
`agent.followup(message)` enqueues a turn, `agent.steer(message)` and
`agent.inject(message)` enqueue step-level messages, and the AgentLoop claims
them at the corresponding boundary. Inbox mutations emit
`agent/inbox/inserted`, `agent/inbox/claimed`, and `agent/inbox/discarded`;
`agent.status` follows `idle` ⇄ `running` transitions.

Each step's claimed messages pass through the `agent/pre-step` waterfall. A
listener can call `next()` to accept them, return `{ kind: 'reject' }` to close
the turn without a model request, or return `{ kind: 'enter', messages }` to
replace the messages that enter the step. A first step rewritten to an empty
message list also closes the turn without a step.

Before a request is streamed, `agent/request` receives the resolved provider
and model as an `LlmCallConfig`; listeners may replace the provider, model, or
optional generation controls. A failed request that produced no model output
passes through `agent/request-error`, where a listener may return
`{ kind: 'retry' }`. Immediately before a turn closes, the awaited serial
`agent/turn-stopping` event runs; a listener that steers the agent keeps the
turn open for another step.

## LLM adapters

The configured provider is registered as the default adapter. Additional
providers register through `ctx.llm.register(name, provider, options)` and are
selected with `LlmRequest.provider`; `listProviders()` reports the registry.
Registration changes emit `llm/adapters-updated`. A stream that fails before
yielding its first chunk is retried up to `llmRetries` times, with an optional
fixed `retryDelayMs`.

## Scope

`kernel/scope.ts` implements the scoped-registration primitive used by the
kernel. Every Agent gets an agent-scoped context (`agent.ctx`) whose
registrations unwind when the Agent is disposed. Dispatching through
`scopeTarget(subject, key)` delivers events to untagged listeners globally and
to tagged listeners whose scope is the dispatch key or one of its ancestors.
`bindScopeParent` links a child scope to its parent, and `Scoped<T>` is carried
by the event `this` type in `bus.ts`.

Agent events and tool pipeline events are scoped to the calling Agent; session
events use the Session service context's scope. Listeners registered on an
agent's `ctx` therefore observe only that agent's work.

## Persistence stores

The kernel owns storage interfaces and their in-memory defaults, not the storage
backend. `EaCoreConfig` accepts:

- `store?: SessionStore`
- `attachmentsStore?: AttachmentStore`
- `spillStore?: SpillStore`
- `settingsStore?: SettingsStore`
- `credentialStore?: CredentialStore`
- `domainStore?: DomainStore`
- `telemetrySink?: TelemetrySink`

When omitted, each service uses its exported `Memory*` implementation. A
consumer such as the server can implement the same interfaces over MongoDB,
SQLite, files, or a remote service and inject them at kernel construction. The
store methods are asynchronous so durable implementations do not require
blocking APIs.

## Registration lifecycle

Tool registrations, tool sources, commands, skills, subagent providers, and
session projections all register through `ctx.effect()`. A contribution made
from a plugin's context is therefore removed automatically when that plugin
fiber disposes, including reload paths; the returned disposer remains available
for earlier explicit removal.

## Optional agent tools

`SubagentTools` and `WorkflowTools` are optional Cordis plugins exported from
`@ejunz/ea-core/tools`. Mount them beside the kernel to expose the `subagent`
and `workflow` model tools:

```ts
await ctx.plugin(EaCoreKernel, config)
await ctx.plugin(SubagentTools)
await ctx.plugin(WorkflowTools)
```

The `subagent` tool delegates to `ctx.subagents` and returns a JSON summary of
the child run. The `workflow` tool starts a `WorkflowRun` with the calling agent
as parent and returns its stop reason, value, and child count. They are not
mounted by default.

## Policy

`EaCoreKernel` accepts `policy` (`authorize` returns `allow | deny | ask`) and
`approval` (`request` returns boolean). `ask` without an approval handler fails closed.
The configured handler is mounted as `ctx.approval`; tool asks pass through the
`approval/request` waterfall, whose listeners may claim the decision or call
`next()` to reach the configured handler.

## Tool concurrency

A model step may return several tool calls. When every resolved call in the
batch declares `concurrencySafe: true`, the AgentLoop runs them concurrently up
to `toolConcurrency` (default 4); otherwise it runs the batch sequentially.
Results are still logged and emitted in the original call order.

## Tests

```sh
node --test packages/ea-core/tests/*.test.ts
```
