import { Service, type Context } from '@ejunz/cordis'

/** One registered skill descriptor. */
export interface SkillDescriptor {
  name: string
  description?: string
  [key: string]: unknown
}

/** In-memory skill registry. */
export class SkillsService extends Service {
  static inject = []

  private readonly skills = new Map<string, SkillDescriptor>()

  constructor(ctx: Context) {
    super(ctx, 'skills')
  }

  /** Register one skill. Returns its disposer. */
  register(skill: SkillDescriptor): () => void {
    if (typeof skill.name !== 'string' || skill.name.length === 0) {
      throw new Error('skill name must be a non-empty string')
    }
    if (this.skills.has(skill.name)) {
      throw new Error(`skill "${skill.name}" is already registered`)
    }
    return this.ctx.effect(() => {
      this.skills.set(skill.name, skill)
      this.ctx.emit('skills/change')
      return () => {
        if (this.skills.get(skill.name) === skill) {
          this.skills.delete(skill.name)
          this.ctx.emit('skills/change')
        }
      }
    }, `skills.register(${skill.name})`)
  }

  get(name: string): SkillDescriptor | undefined {
    return this.skills.get(name)
  }

  list(): SkillDescriptor[] {
    return [...this.skills.values()]
  }
}

export default SkillsService

declare module '@ejunz/cordis' {
  interface Context {
    skills: SkillsService
  }
}
