import { Service, type Context } from '@ejunz/cordis'
import type {} from '../bus.ts'
import type { AssembleContext, PromptAssembly } from '../bus.ts'
import type { ContextSnapshotSection } from '../contracts/llm.ts'
import { scopeOf, scopeTarget } from './scope.ts'

/** One ordered block in the system prompt. */
export interface PromptSection {
  name: string
  order?: number
  text: string | ((context: AssembleContext) => string)
}

/** One ordered runtime-context block. */
export interface PromptContext {
  name: string
  order?: number
  text: string | ((context: AssembleContext) => string)
}

export interface SystemPromptConfig {
  /** Optional base section registered at construction. */
  base?: string
}

function interpolate(text: string, variables: Record<string, string | undefined>): string {
  return text.replace(/\{\{\s*([A-Za-z][A-Za-z0-9_]*)\s*\}\}/g, (_match, name: string) => {
    if (!Object.hasOwn(variables, name)) {
      throw new Error(`unknown prompt variable "{{${name}}}"`)
    }
    const value = variables[name]
    if (value === undefined) throw new Error(`prompt variable "{{${name}}}" has no value`)
    return value
  })
}

/** Render an assembled prompt into the model-facing system string. */
export function renderPrompt(assembly: PromptAssembly): string {
  return assembly.sections
    .map((entry) => interpolate(entry.text, assembly.variables))
    .filter((text) => text.length > 0)
    .join('\n\n')
}

/** Resolve runtime-context contributions, dropping empty sections. */
export function renderContextSections(assembly: PromptAssembly): ContextSnapshotSection[] {
  return assembly.contexts
    .map((entry) => ({ name: entry.name, text: interpolate(entry.text, assembly.variables) }))
    .filter((entry) => entry.text.length > 0)
}

interface PromptEntry {
  name: string
  order?: number
  text: string | ((context: AssembleContext) => string)
}

/** System-prompt assembly service from ordered sections, contexts, and variables. */
export class SystemPromptService extends Service {
  static inject = []

  private readonly sections = new Map<string, PromptEntry>()
  private readonly contexts = new Map<string, PromptEntry>()
  private readonly variables = new Map<string, string>()

  constructor(ctx: Context, config: SystemPromptConfig = {}) {
    super(ctx, 'systemPrompt')
    if (config.base !== undefined && config.base.length > 0) {
      this.sections.set('base', { name: 'base', text: config.base })
    }
  }

  /** Add or replace one section. Returns its disposer. */
  add(section: PromptSection): () => void {
    this.sections.set(section.name, section)
    this.ctx.emit('system-prompt/change')
    return () => {
      if (this.sections.get(section.name) === section) {
        this.sections.delete(section.name)
        this.ctx.emit('system-prompt/change')
      }
    }
  }

  remove(name: string): void {
    if (this.sections.delete(name)) this.ctx.emit('system-prompt/change')
  }

  /** Add or replace one runtime-context block. Returns its disposer. */
  addContext(context: PromptContext): () => void {
    this.contexts.set(context.name, context)
    this.ctx.emit('system-prompt/change')
    return () => {
      if (this.contexts.get(context.name) === context) {
        this.contexts.delete(context.name)
        this.ctx.emit('system-prompt/change')
      }
    }
  }

  removeContext(name: string): void {
    if (this.contexts.delete(name)) this.ctx.emit('system-prompt/change')
  }

  /** Set or clear one prompt variable. */
  setVariable(name: string, value: string | undefined): void {
    if (value === undefined) this.variables.delete(name)
    else this.variables.set(name, value)
    this.ctx.emit('system-prompt/change')
  }

  /** Build and run the `system-prompt/assemble` waterfall. */
  async assemble(context: AssembleContext = {}): Promise<PromptAssembly> {
    const resolve = (entry: PromptEntry): string | undefined => {
      const value = typeof entry.text === 'function' ? entry.text(context) : entry.text
      return value.length > 0 ? value : undefined
    }
    const assembly: PromptAssembly = {
      sections: [...this.sections.values()]
        .sort((left, right) => (left.order ?? 0) - (right.order ?? 0))
        .map((entry) => ({ name: entry.name, text: resolve(entry) ?? '' })),
      contexts: [...this.contexts.values()]
        .sort((left, right) => (left.order ?? 0) - (right.order ?? 0))
        .map((entry) => ({ name: entry.name, text: resolve(entry) ?? '' })),
      tools: [],
      variables: Object.fromEntries(this.variables),
    }
    const carrier = scopeTarget(this, context.scope ?? scopeOf(this.ctx))
    return await this.ctx.waterfall(carrier, 'system-prompt/assemble', assembly, context, () => Promise.resolve(assembly))
  }

  /** Assemble and render the prompt. */
  async render(context: AssembleContext = {}): Promise<string> {
    return renderPrompt(await this.assemble(context))
  }
}

export default SystemPromptService


declare module '@ejunz/cordis' {
  interface Context {
    systemPrompt: SystemPromptService
  }
}
