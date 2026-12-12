import type { ReactNode } from 'react'
import { MarkdownText } from '../primitives/markdown/MarkdownText'

export { MarkdownText }

export function JsonTree({ data, label, className }: { data: unknown; label: string; className?: string }) {
  return <pre className={className} aria-label={label}>{JSON.stringify(data, null, 2)}</pre>
}

export function Tooltip({ children, label }: { children: ReactNode; label: string | (() => string); side?: string; delayMs?: number }) {
  const value = typeof label === 'function' ? label() : label
  return <span title={value}>{children}</span>
}
