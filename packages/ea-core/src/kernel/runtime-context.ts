import type { ContextSnapshotSection, MessageSource } from '../contracts/llm.ts'
import type { ContentBlock } from '../contracts/tool.ts'
import type { Session } from './session.ts'

const CLEARED = '<system-reminder>\nCurrent runtime context: none. Earlier runtime-context snapshots no longer apply.\n</system-reminder>'
const FIRST_INTRO = 'The following information describes your current session:'
const REPLACE_INTRO = 'The following information describes your current session. It replaces earlier versions of this context, including any retained in conversation summaries.'

function escapeSystemReminder(text: string): string {
  return text.replace(/<\/system-reminder\s*>/gi, (tag) => `<\\${tag.slice(1)}`)
}

function previousRuntimeContext(session: Session): { found: boolean; sections?: readonly ContextSnapshotSection[] } {
  for (let index = session.history.length - 1; index >= 0; index -= 1) {
    const event = session.history[index]
    if (event?.type !== 'user/message' || event.source?.kind !== 'runtime-context') continue
    return { found: true, ...(event.source.sections === undefined ? {} : { sections: event.source.sections }) }
  }
  return { found: false }
}

/**
 * Build one runtime-context snapshot only when the current contributions differ
 * from the last retained snapshot. The first snapshot introduces itself; later
 * snapshots announce supersession, and an emptied snapshot clears prior facts.
 */
export function projectRuntimeContext(
  session: Session,
  sections: readonly ContextSnapshotSection[],
): { content: ContentBlock[]; source: MessageSource } | undefined {
  const previous = previousRuntimeContext(session)
  if (!previous.found && sections.length === 0) return undefined
  if (previous.found
    && previous.sections !== undefined
    && JSON.stringify(previous.sections) === JSON.stringify(sections)) return undefined
  const body = sections.map((section) => section.text).join('\n\n')
  const text = sections.length === 0
    ? CLEARED
    : `<system-reminder>\n${previous.found ? REPLACE_INTRO : FIRST_INTRO}\n\n${escapeSystemReminder(body)}\n</system-reminder>`
  return {
    content: [{ type: 'text', text }],
    source: {
      kind: 'runtime-context',
      form: 'snapshot',
      sections,
    },
  }
}
