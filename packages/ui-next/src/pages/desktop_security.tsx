import { browserSupportsWebAuthn, platformAuthenticatorIsAvailable, startRegistration } from '@simplewebauthn/browser';
import {
  useEffect, useMemo, useRef, useState, type FormEvent,
} from 'react';
import { Button } from '../components/button';
import { Glass } from '../components/glass';
import { Input } from '../components/input';
import { Modal } from '../components/modal';
import { Notification } from '../components/notification';
import { usePageData, useUserContext } from '../context/page-data';
import { useBuildUrl } from '../hooks/use-build-url';
import { i18n } from '../service/i18n';
import './desktop_security.css';

interface Geoip {
  display?: string;
}

interface UserAgentInfo {
  os?: { name?: string };
  browser?: { name?: string; version?: string };
}

interface Session {
  _id: string;
  updateAt?: string | number;
  createAt?: string | number;
  createHost?: string;
  updateIp?: string;
  updateUa?: string;
  createUa?: string;
  updateUaInfo?: UserAgentInfo;
  updateGeoip?: Geoip;
  isCurrent?: boolean;
}

interface Authenticator {
  credentialID: string;
  name?: string;
  credentialType?: string;
  credentialDeviceType?: string;
  authenticatorAttachment?: 'platform' | 'cross-platform';
  regat?: number;
  fmt?: string;
}

type AuthnType = 'platform' | 'cross-platform';

type DialogState =
  | { kind: 'choose' }
  | { kind: 'tfa' }
  | { kind: 'authn'; credential: Record<string, unknown> }
  | null;

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function randomBase32(length: number): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => BASE32[byte % BASE32.length]).join('');
}

function formatTime(value?: string | number): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString();
}

type GlyphKind = 'phone' | 'shield' | 'key' | 'desktop';

function Glyph({ kind }: { kind: GlyphKind }) {
  const props = {
    width: 20,
    height: 20,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  };
  switch (kind) {
    case 'phone':
      return <svg {...props}><rect x="7" y="2.5" width="10" height="19" rx="2" /><path d="M11 18.5h2" /></svg>;
    case 'shield':
      return <svg {...props}><path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z" /><path d="M9 12l2 2 4-4" /></svg>;
    case 'key':
      return <svg {...props}><circle cx="8" cy="15" r="4" /><path d="M11 12l8-8M16 4h4v4" /></svg>;
    default:
      return <svg {...props}><rect x="4" y="5" width="16" height="11" rx="1.5" /><path d="M2 19h20" /></svg>;
  }
}

function describeUserAgent(session: Session): { os: string; browser: string } {
  const info = session.updateUaInfo;
  if (info) {
    return {
      os: info.os?.name || '',
      browser: [info.browser?.name, info.browser?.version].filter(Boolean).join(' '),
    };
  }
  return { os: '', browser: session.updateUa || session.createUa || '' };
}

async function requestJson(url: string, body: Record<string, unknown>): Promise<any> {
  const response = await fetch(url, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (data?.error) {
    const error = data.error;
    const message = Array.isArray(error.params)
      ? i18n(error.message, ...error.params)
      : error.message;
    throw new Error(message || i18n('Request failed'));
  }
  if (!response.ok) throw new Error(response.statusText || i18n('Request failed'));
  return data;
}

function errorMessage(failure: unknown): string {
  return failure instanceof Error ? failure.message : String(failure);
}

function reloadWithNotice(message: string) {
  Notification.success(message);
  window.setTimeout(() => window.location.reload(), 1200);
}

function TfaDialog({ uname, url, onClose }: { uname: string; url: string; onClose: () => void }) {
  const [secret] = useState(() => randomBase32(13));
  const [revealed, setRevealed] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const uri = `otpauth://totp/Ejunz:${uname}?secret=${secret}&issuer=Ejunz`;

  useEffect(() => {
    let cancelled = false;
    void import('qrcode').then((QRCode) => {
      if (cancelled || !canvasRef.current) return;
      return QRCode.toCanvas(canvasRef.current, uri);
    }).catch((failure) => {
      if (!cancelled) setError(errorMessage(failure));
    });
    return () => { cancelled = true; };
  }, [uri]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (!code.trim()) {
      setError(i18n('6-Digit Code'));
      return;
    }
    setBusy(true);
    setError('');
    try {
      await requestJson(url, { operation: 'enable_tfa', code: code.trim(), secret });
      reloadWithNotice(i18n('Successfully enabled.'));
    } catch (failure) {
      setError(errorMessage(failure));
      setBusy(false);
    }
  }

  return (
    <Modal className="security-modal"
      title={i18n('Two Factor Authentication')}
      defaultOpen
      onOpenChange={(open) => { if (!open) onClose(); }}
      footer={(
        <>
          <Button onClick={onClose}>{i18n('Cancel')}</Button>
          <Button variant="filled" disabled={busy} onClick={() => formRef.current?.requestSubmit()}>
            {busy ? i18n('Saving…') : i18n('Confirm')}
          </Button>
        </>
      )}
    >
      <form ref={formRef} className="security-dialog-form" onSubmit={(event) => void submit(event)}>
        <p>{i18n('Please use your two factor authentication app to scan the qrcode below:')}</p>
        <div>
          <canvas ref={canvasRef} />
        </div>
        <Button type="button" size="sm" onClick={() => setRevealed(true)}>
          {revealed ? secret : i18n('Click to show secret')}
        </Button>
        <label>
          <span>{i18n('6-Digit Code')}</span>
          <Input name="tfa_code" value={code} onValueChange={setCode} autoComplete="one-time-code" inputMode="numeric" autoFocus />
        </label>
        {error ? <div className="security-notice security-notice--error" role="alert">{error}</div> : null}
      </form>
    </Modal>
  );
}

function AuthnNameDialog({
  credential, url, onClose,
}: { credential: Record<string, unknown>; url: string; onClose: () => void }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const formRef = useRef<HTMLFormElement>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (!name.trim()) {
      setError(i18n('Please enter a name'));
      return;
    }
    setBusy(true);
    setError('');
    try {
      await requestJson(url, { operation: 'enable_authn', name: name.trim(), result: credential });
      reloadWithNotice(i18n('Successfully enabled.'));
    } catch (failure) {
      setError(errorMessage(failure));
      setBusy(false);
    }
  }

  return (
    <Modal className="security-modal"
      title={i18n('Add Authenticator')}
      defaultOpen
      onOpenChange={(open) => { if (!open) onClose(); }}
      footer={(
        <>
          <Button onClick={onClose}>{i18n('Cancel')}</Button>
          <Button variant="filled" disabled={busy} onClick={() => formRef.current?.requestSubmit()}>
            {busy ? i18n('Saving…') : i18n('Confirm')}
          </Button>
        </>
      )}
    >
      <form ref={formRef} className="security-dialog-form" onSubmit={(event) => void submit(event)}>
        <label>
          <span>{i18n('Name')}</span>
          <Input name="webauthn_name" value={name} onValueChange={setName} autoComplete="off" autoFocus />
        </label>
        {error ? <div className="security-notice security-notice--error" role="alert">{error}</div> : null}
      </form>
    </Modal>
  );
}

interface ChooseAuthDialogProps {
  onClose: () => void;
  onPickTfa: () => void;
  onPickAuthn: (type: AuthnType) => void;
}

function ChooseAuthDialog({ onClose, onPickTfa, onPickAuthn }: ChooseAuthDialogProps) {
  const [platformAvailable, setPlatformAvailable] = useState<boolean | null>(null);
  const webAuthnSupported = window.isSecureContext && browserSupportsWebAuthn();

  useEffect(() => {
    if (!webAuthnSupported) return;
    let cancelled = false;
    void platformAuthenticatorIsAvailable()
      .then((available) => { if (!cancelled) setPlatformAvailable(available); })
      .catch(() => { if (!cancelled) setPlatformAvailable(false); });
    return () => { cancelled = true; };
  }, [webAuthnSupported]);

  return (
    <Modal className="security-modal" title={i18n('Choose Authenticator Type')} defaultOpen onOpenChange={(open) => { if (!open) onClose(); }}>
      <ul className="security-option-list">
        <li>
          <Button className="security-option" type="button" onClick={onPickTfa}>
            <Glyph kind="phone" /> {i18n('Two Factor Authentication')}
          </Button>
        </li>
        {!webAuthnSupported ? (
          <li>
            <span>
              <span><Glyph kind="shield" /></span>
              <span>
                {window.isSecureContext
                  ? i18n("Your browser doesn't support WebAuthn.")
                  : i18n('Webauthn is not available in insecure context.')}
              </span>
            </span>
          </li>
        ) : (
          <>
            <li>
              {platformAvailable ? (
                <Button className="security-option" type="button" onClick={() => onPickAuthn('platform')}>
                  <Glyph kind="shield" /> {i18n('Your Device')}
                </Button>
              ) : (
                <span>
                  <span><Glyph kind="shield" /></span>
                  <span>{i18n("Your browser doesn't support platform authenticator.")}</span>
                </span>
              )}
            </li>
            <li>
              <Button className="security-option" type="button" onClick={() => onPickAuthn('cross-platform')}>
                <Glyph kind="key" /> {i18n('Multi Platform Authenticator')}
              </Button>
            </li>
          </>
        )}
      </ul>
    </Modal>
  );
}

function AuthenticatorList({ authenticators, url }: { authenticators: Authenticator[]; url: string }) {
  if (!authenticators.length) {
    return <p>{i18n('No authenticators have been added yet.')}</p>;
  }
  return (
    <ul className="security-list">
      {authenticators.map((authenticator) => (
        <li key={authenticator.credentialID}>
          <span>
            <Glyph kind={authenticator.authenticatorAttachment === 'platform' ? 'shield' : 'key'} />
          </span>
          <div>
            <p>
              {authenticator.name || i18n('Authenticator')}
              <span> ({authenticator.credentialID.slice(0, 6)})</span>
            </p>
            {authenticator.fmt ? <p>{i18n('Type')}: {authenticator.fmt}</p> : null}
            {authenticator.credentialDeviceType ? (
              <p>{i18n('Device Type')}: {authenticator.credentialDeviceType}</p>
            ) : null}
            {authenticator.regat ? (
              <p>{i18n('Registered at')}: {formatTime(authenticator.regat)}</p>
            ) : null}
          </div>
          <form method="post" action={url}>
            <input type="hidden" name="id" value={authenticator.credentialID} />
            <input type="hidden" name="operation" value="disable_authn" />
            <Button type="submit">{i18n('Remove')}</Button>
          </form>
        </li>
      ))}
    </ul>
  );
}

export default function DesktopSecurity() {
  const { args } = usePageData();
  const user = useUserContext();
  const buildUrl = useBuildUrl();
  const url = buildUrl('desktop_security');

  const sessions = useMemo(
    () => (Array.isArray(args.sessions) ? args.sessions as Session[] : []),
    [args.sessions],
  );
  const authenticators = useMemo(
    () => (Array.isArray(args.authenticators) ? args.authenticators as Authenticator[] : []),
    [args.authenticators],
  );

  const [dialog, setDialog] = useState<DialogState>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const hasLocalMail = typeof user.mail === 'string' && user.mail.endsWith('.local');
  const currentPasswordLabel = args.sudoUid ? i18n("SuperUser's Password") : i18n('Current Password');
  const geoipProvider = typeof args.geoipProvider === 'string' ? args.geoipProvider : '';

  const closeDialog = () => setDialog(null);

  async function beginAuthn(type: AuthnType) {
    setDialog(null);
    setBusy(true);
    setError('');
    try {
      const authnInfo = await requestJson(url, { operation: 'register', type });
      if (!authnInfo.authOptions) throw new Error(i18n('Failed to fetch registration data.'));
      Notification.info(i18n('Please follow the instructions on your device to complete the verification.'));
      const credential = await startRegistration({ optionsJSON: authnInfo.authOptions });
      setDialog({ kind: 'authn', credential: credential as unknown as Record<string, unknown> });
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  async function changeMail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const password = (form.elements.namedItem('password') as HTMLInputElement)?.value || '';
    const mail = (form.elements.namedItem('mail') as HTMLInputElement)?.value || '';
    if (!password) {
      (form.elements.namedItem('password') as HTMLInputElement)?.focus();
      return;
    }
    if (!mail) {
      (form.elements.namedItem('mail') as HTMLInputElement)?.focus();
      return;
    }
    setBusy(true);
    setError('');
    try {
      await requestJson(url, { operation: 'change_mail', password, mail });
      reloadWithNotice(i18n('Successfully changed.'));
    } catch (failure) {
      setError(errorMessage(failure));
      setBusy(false);
    }
  }

  return (
    <main className="security-page">
      <header className="security-page__heading">
        <p>{i18n('Account')}</p>
        <h1>{i18n('Security')}</h1>
        <span>{i18n('Manage your password, authenticators, and active sessions.')}</span>
      </header>
      {hasLocalMail ? <div className="security-notice security-notice--warning" role="status">{i18n("You haven't set an email.")}</div> : null}
      {error ? <div className="security-notice security-notice--error" role="alert">{error}</div> : null}
      <div className="security-page__grid">
        <Glass className="security-panel"><h2>{i18n('Change Email')}</h2>
          <form className="security-form" method="post" action={url} onSubmit={(event) => void changeMail(event)}>
            <label>
              <span>{currentPasswordLabel}</span>
              <Input type="password" name="password" required autoComplete="current-password" />
            </label>
            <label>
              <span>{i18n('Current Email')}</span>
              <Input type="text" name="currentEmail" defaultValue={user.mail || ''} disabled />
            </label>
            <label>
              <span>{i18n('New Email')}</span>
              <Input type="text" name="mail" required autoComplete="email" />
            </label>
            <div>
              <Button type="submit" variant="filled" disabled={busy}>
                {busy ? i18n('Saving…') : i18n('Change Email')}
              </Button>
            </div>
          </form>
        </Glass>

        <Glass className="security-panel"><h2>{i18n('Change Password')}</h2>
          <form className="security-form" method="post" action={url}>
            <input type="hidden" name="operation" value="change_password" />
            <label>
              <span>{currentPasswordLabel}</span>
              <Input type="password" name="current" required autoComplete="current-password" />
            </label>
            <label>
              <span>{i18n('New Password')}</span>
              <Input type="password" name="password" required autoComplete="new-password" />
            </label>
            <label>
              <span>{i18n('Repeat Password')}</span>
              <Input type="password" name="verifyPassword" required autoComplete="new-password" />
            </label>
            <div>
              <Button type="submit" variant="filled">{i18n('Change Password')}</Button>
            </div>
          </form>
        </Glass>
      </div>

      <Glass className="security-panel"><h2>{i18n('Authenticators')}</h2>
        <div className="security-panel__actions">
          <Button variant="filled" onClick={() => setDialog({ kind: 'choose' })} disabled={busy}>
            ＋ {i18n('Add Authenticator')}
          </Button>
        </div>

        <ul className="security-list">
          {user.tfa ? (
            <li>
              <span><Glyph kind="phone" /></span>
              <div>
                <p>
                  {i18n('Authenticator')}: {i18n('Two Factor Authentication')}
                </p>
              </div>
              <form method="post" action={url}>
                <input type="hidden" name="operation" value="disable_tfa" />
                <Button type="submit">{i18n('Remove')}</Button>
              </form>
            </li>
          ) : null}
        </ul>

        <AuthenticatorList authenticators={authenticators} url={url} />

        {!user.tfa && !authenticators.length ? (
          <p>{i18n('Two-factor authentication is not enabled.')}</p>
        ) : null}
      </Glass>

      <Glass className="security-panel"><h2>{i18n('Active Sessions')}</h2>
        <ul className="security-list">
          {sessions.map((session) => {
            const ua = describeUserAgent(session);
            const location = session.updateGeoip?.display || session.updateIp || '';
            return (
              <li key={session._id}>
                <span><Glyph kind="desktop" /></span>
                <div>
                  <p>
                    {i18n('Last Update At')}: {formatTime(session.updateAt)}
                    {session.isCurrent ? (
                      <span> ✓ {i18n('This is the current session')}</span>
                    ) : null}
                  </p>
                  {session.createHost ? <p>{i18n('Hostname')}: {session.createHost}</p> : null}
                  {location ? <p>{i18n('Location')}: {location}</p> : null}
                  {ua.os ? <p>{i18n('Operating System')}: {ua.os}</p> : null}
                  {ua.browser ? <p>{i18n('Browser')}: {ua.browser}</p> : null}
                </div>
                {!session.isCurrent ? (
                  <form method="post" action={url}>
                    <input type="hidden" name="operation" value="delete_token" />
                    <input type="hidden" name="tokenDigest" value={session._id} />
                    <Button type="submit">{i18n('Logout This Session')}</Button>
                  </form>
                ) : null}
              </li>
            );
          })}
        </ul>

        {!sessions.length ? <p>{i18n('No active sessions.')}</p> : null}

        <div>
          <form className="security-session-actions" method="post" action={url}>
            <input type="hidden" name="operation" value="delete_all_tokens" />
            <Button type="submit" variant="filled">{i18n('Logout All Sessions')}</Button>
          </form>
          {geoipProvider ? (
            <p
              // Server-provided geoip attribution may contain markup.
              dangerouslySetInnerHTML={{ __html: geoipProvider }}
            />
          ) : null}
        </div>
      </Glass>

      {dialog?.kind === 'choose' ? (
        <ChooseAuthDialog
          onClose={closeDialog}
          onPickTfa={() => setDialog({ kind: 'tfa' })}
          onPickAuthn={(type) => void beginAuthn(type)}
        />
      ) : null}

      {dialog?.kind === 'tfa' ? (
        <TfaDialog uname={user.uname || ''} url={url} onClose={closeDialog} />
      ) : null}

      {dialog?.kind === 'authn' ? (
        <AuthnNameDialog credential={dialog.credential} url={url} onClose={closeDialog} />
      ) : null}
    </main>
  );
}
