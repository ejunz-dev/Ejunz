import { useRef, useState, type FormEvent } from 'react';
import { Button } from '../components/button';
import { Input } from '../components/input';
import { usePageData } from '../context/page-data';
import { useBuildUrl } from '../hooks/use-build-url';
import { i18n } from '../service/i18n';
import './user_login.css';

async function fetchJSON(input: string, init?: RequestInit) {
  const res = await fetch(input, init);
  const data = await res.json().catch(() => ({} as any));
  if (!res.ok || data?.error) throw new Error(data?.error || res.statusText || i18n('Request failed'));
  return data;
}

async function verifyWebauthn(uname: string): Promise<string> {
  if (!window.isSecureContext || !('credentials' in navigator)) {
    throw new Error(i18n('Your browser does not support WebAuthn or you are not in secure context.'));
  }
  const info = await fetchJSON(`/user/webauthn?uname=${encodeURIComponent(uname)}`);
  if (!info.authOptions) throw new Error(i18n('Failed to fetch registration data.'));
  const { startAuthentication } = await import('@simplewebauthn/browser');
  const result = await startAuthentication({ optionsJSON: info.authOptions });
  await fetchJSON('/user/webauthn', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ result }),
  });
  return info.authOptions.challenge;
}

export default function UserLogin() {
  const { url } = usePageData();
  const buildUrl = useBuildUrl();
  const query = new URLSearchParams((url || '').split('?')[1] || '');
  const redirect = query.get('redirect') || '';
  const formRef = useRef<HTMLFormElement>(null);
  const [step, setStep] = useState<'credentials' | 'verify'>('credentials');
  const [methods, setMethods] = useState({ authn: false, tfa: false });
  const [tfaCode, setTfaCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const setField = (name: string, value: string) => {
    const field = formRef.current?.elements.namedItem(name) as HTMLInputElement | null;
    if (field) field.value = value;
  };
  const getUname = () => (
    (formRef.current?.elements.namedItem('uname') as HTMLInputElement | null)?.value || ''
  );
  const submit = () => formRef.current?.submit();

  async function runWebauthn() {
    setBusy(true);
    setError('');
    try {
      const challenge = await verifyWebauthn(getUname());
      setField('authnChallenge', challenge);
      submit();
    } catch (e: any) {
      setError(e?.message || String(e));
      setBusy(false);
    }
  }

  function submitTfa() {
    if (!tfaCode) return;
    setField('tfa', tfaCode);
    submit();
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (step === 'verify') {
      if (methods.tfa && tfaCode) submitTfa();
      else if (methods.authn) await runWebauthn();
      return;
    }

    const uname = getUname();
    if (!uname) return;
    setBusy(true);
    setError('');
    try {
      const { authn, tfa } = await fetchJSON(`/user/tfa?q=${encodeURIComponent(uname)}`);
      if (authn || tfa) {
        setMethods({ authn: !!authn, tfa: !!tfa });
        setStep('verify');
        setBusy(false);
        if (authn && !tfa) await runWebauthn();
      } else {
        submit();
      }
    } catch (err: any) {
      setError(err?.message || String(err));
      setBusy(false);
    }
  }

  return (
    <main className="uix-login">
      <section className="uix-login__card" aria-labelledby="login-title">
        <h1 id="login-title">{i18n('Login')}</h1>
        {error ? <div className="uix-login__error" role="alert">{error}</div> : null}
        <form method="POST" ref={formRef} onSubmit={handleSubmit}>
          <div className="uix-login__fields" hidden={step !== 'credentials'}>
            <label className="uix-login__field">
              <span>{i18n('Username')}</span>
              <Input name="uname" type="text" autoComplete="username" autoFocus required />
            </label>
            <label className="uix-login__field">
              <span>{i18n('Password')}</span>
              <Input name="password" type="password" autoComplete="current-password" required />
            </label>
            <label className="uix-login__remember">
              <input type="checkbox" name="rememberme" />
              <span>{i18n('Remember me')}</span>
            </label>
            <Button type="submit" variant="filled" disabled={busy} loading={busy}>
              {i18n('Login')}
            </Button>
            <a href={buildUrl('user_lostpass')}>{i18n('Forgot Password and/or Username')}</a>
          </div>
          <div className="uix-login__fields" hidden={step !== 'verify'}>
            <p>{i18n('Your account has two factor authentication enabled. Please choose an authenticator to verify.')}</p>
            {methods.authn ? (
              <Button type="button" disabled={busy} loading={busy} onClick={runWebauthn}>
                {i18n('Use Authenticator')}
              </Button>
            ) : null}
            {methods.tfa ? (
              <>
                <label className="uix-login__field">
                  <span>{i18n('6-Digit Code')}</span>
                  <Input
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    value={tfaCode}
                    onValueChange={setTfaCode}
                    autoFocus={!methods.authn}
                  />
                </label>
                <Button type="button" disabled={!tfaCode} onClick={submitTfa}>
                  {i18n('Use TFA Code')}
                </Button>
              </>
            ) : null}
          </div>
          <input type="hidden" name="tfa" defaultValue="" />
          <input type="hidden" name="authnChallenge" defaultValue="" />
          {redirect ? <input type="hidden" name="redirect" value={redirect} /> : null}
        </form>
      </section>
    </main>
  );
}
