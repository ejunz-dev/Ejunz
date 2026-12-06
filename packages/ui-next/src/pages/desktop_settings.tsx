import { useMemo, useState, type FormEvent } from 'react';
import { Button } from '../components/button';
import { Checkbox } from '../components/checkbox';
import { Glass } from '../components/glass';
import { Input } from '../components/input';
import { RadioGroup } from '../components/radio-group';
import { Select } from '../components/select';
import { usePageData, useUserContext } from '../context/page-data';
import { useBuildUrl } from '../hooks/use-build-url';
import { i18n } from '../service/i18n';

const FLAG_HIDDEN = 1;
const FLAG_DISABLED = 2;
const FLAG_SECRET = 4;

interface Setting {
  family: string;
  key: string;
  name: string;
  desc?: string;
  type: string;
  subType?: string;
  range?: [string, string][] | Record<string, string> | null;
  value: unknown;
  flag?: number;
}

function stringValue(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'object') return JSON.stringify(value, null, 2);
  return String(value);
}

function optionsOf(range: Setting['range']): [string, string][] {
  if (Array.isArray(range)) return range.map((item) => [String(item[0]), String(item[1])]);
  if (range && typeof range === 'object') return Object.entries(range).map(([value, label]) => [value, String(label)]);
  return [];
}

function SettingControl({ setting, value }: { setting: Setting; value: unknown }) {
  const disabled = Boolean((setting.flag || 0) & FLAG_DISABLED);
  const secret = Boolean((setting.flag || 0) & FLAG_SECRET);
  const current = secret ? '' : stringValue(value);
  const label = i18n(setting.name || setting.key);
  const help = setting.desc ? <small>{i18n(setting.desc)}</small> : null;

  if (setting.type === 'boolean') {
    return (
      <div style={{ display: 'grid', gap: '0.4rem' }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <Checkbox name={setting.key} value="on" defaultChecked={Boolean(value)} disabled={disabled} />
          <span>{label}</span>
        </label>
        {help}
        {!disabled ? <input type="hidden" name={`booleanKeys.${setting.key}`} value="true" /> : null}
      </div>
    );
  }

  if (setting.type === 'select' || setting.type === 'radio' || setting.type === 'image_radio') {
    const options = optionsOf(setting.range);
    if (setting.type === 'select') {
      return (
        <label style={{ display: 'grid', gap: '0.4rem' }}>
          <span>{label}</span>
          <Select name={setting.key} defaultValue={current} disabled={disabled} items={options.map(([option, text]) => ({ value: option, label: i18n(text) }))} />
          {help}
        </label>
      );
    }
    return (
      <fieldset disabled={disabled} style={{ display: 'grid', gap: '0.5rem', border: 0, padding: 0, margin: 0 }}>
        <legend>{label}</legend>
        <RadioGroup
          name={setting.key}
          defaultValue={current}
          disabled={disabled}
          orientation="horizontal"
          items={options.map(([option, text]) => ({
            value: option,
            label: <>{setting.type === 'image_radio' && /^(\/|https?:)/.test(option) ? <img src={option} alt="" width="32" height="32" /> : null}{i18n(text)}</>,
          }))}
        />
        {help}
      </fieldset>
    );
  }

  if (setting.type === 'textarea' || setting.type === 'markdown' || setting.type === 'yaml') {
    return (
      <label style={{ display: 'grid', gap: '0.4rem' }}>
        <span>{label}</span>
        <textarea
          name={setting.key}
          defaultValue={current}
          disabled={disabled}
          placeholder={secret ? i18n('(Not changed)') : undefined}
          rows={setting.subType === 'yaml' ? 8 : setting.type === 'markdown' ? 6 : 4}
        />
        {help}
      </label>
    );
  }

  const inputType = ['password', 'number', 'float'].includes(setting.type) ? (setting.type === 'float' ? 'number' : setting.type) : 'text';
  return (
    <label style={{ display: 'grid', gap: '0.4rem' }}>
      <span>{label}</span>
      <Input
        name={setting.key}
        type={inputType}
        step={setting.type === 'float' ? 'any' : undefined}
        defaultValue={current}
        disabled={disabled}
        placeholder={secret ? i18n('(Not changed)') : undefined}
      />
      {help}
    </label>
  );
}

function AvatarControls() {
  const user = useUserContext();
  const buildUrl = useBuildUrl();
  const [kind, setKind] = useState('gravatar');
  const [value, setValue] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const placeholder = kind === 'gravatar' ? 'Email address' : kind === 'github' ? 'Github username' : 'QQ ID';

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const body = kind === 'upload' ? new FormData() : new URLSearchParams({ avatar: `${kind}:${value}` });
      if (kind === 'upload') {
        if (!file) throw new Error(i18n('Please select a file.'));
        (body as FormData).append('file', file);
      }
      const response = await fetch(buildUrl('desktop_avatar'), {
        method: 'POST',
        credentials: 'same-origin',
        headers: body instanceof URLSearchParams ? { 'Content-Type': 'application/x-www-form-urlencoded' } : undefined,
        body,
      });
      if (!response.ok) throw new Error(i18n('Request failed'));
      window.location.reload();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Glass style={{ display: 'grid', gap: '1rem', padding: '1rem' }}>
      <h2>{i18n('Avatar')}</h2>
      <p>{i18n('You can also upload your avatar to Gravatar and it will be automatically updated here.')}</p>
      <img src={user.avatarUrl || user.avatar || '/img/avatar.png'} alt={user.uname || ''} width="96" height="96" style={{ borderRadius: '50%', objectFit: 'cover' }} />
      <form onSubmit={(event) => void submit(event)} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', alignItems: 'end', gap: '0.75rem' }}>
        <label style={{ display: 'grid', gap: '0.4rem' }}>
          <span>{i18n('Avatar source')}</span>
          <Select
            value={kind}
            onValueChange={setKind}
            items={[
              { value: 'gravatar', label: i18n('Gravatar') },
              { value: 'github', label: i18n('Github') },
              { value: 'qq', label: i18n('QQ') },
              { value: 'upload', label: i18n('Upload') },
            ]}
          />
        </label>
        {kind === 'upload' ? (
          <label style={{ display: 'grid', gap: '0.4rem' }}>
            <span>{i18n('Image file')}</span>
            <input type="file" accept=".jpg,.jpeg,.png" onChange={(event) => setFile(event.target.files?.[0] || null)} />
          </label>
        ) : (
          <label style={{ display: 'grid', gap: '0.4rem' }}>
            <span>{i18n('Avatar value')}</span>
            <Input value={value} onValueChange={setValue} placeholder={i18n(placeholder)} />
          </label>
        )}
        {error ? <p role="alert">{error}</p> : null}
        <Button type="submit" variant="filled" disabled={busy}>{busy ? i18n('Saving…') : i18n('Confirm')}</Button>
      </form>
    </Glass>
  );
}

export default function DesktopSettings() {
  const { args } = usePageData();
  const category = String(args.category || 'preference');
  const current = args.current || {};
  const settings = Array.isArray(args.settings) ? args.settings as Setting[] : [];
  const grouped = useMemo(() => {
    const families = new Map<string, Setting[]>();
    settings.forEach((setting) => {
      if ((setting.flag || 0) & FLAG_HIDDEN || setting.family === 'setting_storage') return;
      if (category === 'account' && setting.key === 'avatar') return;
      if (!families.has(setting.family)) families.set(setting.family, []);
      families.get(setting.family)!.push(setting);
    });
    return [...families.entries()];
  }, [category, settings]);
  return (
    <main style={{ display: 'grid', gap: '1rem', width: 'min(960px, calc(100% - 2rem))', margin: '1rem auto 2rem' }}>
      {category === 'account' ? <AvatarControls /> : null}
      <form method="post" action={window.location.href} data-settings-save-form style={{ display: 'grid', gap: '1rem' }}>
        <input type="hidden" name="category" value={category} />
        {grouped.map(([family, familySettings]) => (
          <Glass key={family} style={{ display: 'grid', gap: '1rem', padding: '1rem' }}>
            <h2>{i18n(family)}</h2>
            {familySettings.map((setting) => {
              const value = current[setting.key] == null ? setting.value : current[setting.key];
              return <SettingControl key={setting.key} setting={setting} value={value} />;
            })}
          </Glass>
        ))}
        <div style={{ display: 'flex', justifyContent: 'flex-end' }} data-settings-save-control><Button type="submit" variant="filled">{i18n('Save All Changes')}</Button></div>
      </form>
    </main>
  );
}
