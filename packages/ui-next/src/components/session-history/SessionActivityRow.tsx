import { i18n } from '@/i18n';
import type { SessionActivityPreview, SessionSendStatus } from './runtime/activity-preview';
import css from './SessionActivityRow.module.css';

function flatLine(value: string): string {
  return value.replace(/\s*\n\s*/g, ' ').replace(/\s+/g, ' ').trim();
}

export function SessionActivityRow({ activity, error, active }: { activity?: SessionActivityPreview; error?: string; active: boolean }) {
  const text = error ? `${i18n('Error')} · ${flatLine(error)}` : activity?.text;
  if (!text) return <div className={`${css.root} ${css.empty}`} aria-hidden="true" />;

  const separator = text.indexOf(' · ');
  const title = separator < 0 ? text : text.slice(0, separator);
  const output = separator < 0 ? '' : flatLine(text.slice(separator + 3));
  const kind = error ? 'error' : activity?.kind ?? 'agent';
  const sendStatus = error ? undefined : activity?.sendStatus;
  const statusLabel: Record<SessionSendStatus, string> = {
    sending: i18n('Sending'),
    sent: i18n('Sent'),
    failed: i18n('Send failed'),
  };

  return <div className={css.root} data-active={active || undefined} title={text}>
    <span className={css.index}>
      {sendStatus ? <span className={`${css.sendState} ${css[`sendState${sendStatus[0]!.toUpperCase()}${sendStatus.slice(1)}`]}`} role="status" aria-label={statusLabel[sendStatus]} title={statusLabel[sendStatus]}>
        {sendStatus === 'sending' ? <span className={css.sendSpinner} /> : sendStatus === 'sent' ? '✓' : '!'}
      </span> : `#${activity?.index ?? 1}`}
    </span>
    <span className={`${css.title} ${css[`title${kind[0]!.toUpperCase()}${kind.slice(1)}`]}`}>{title}</span>
    {output ? <span className={css.output}>{output}</span> : null}
  </div>;
}
