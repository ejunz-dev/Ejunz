import { useMemo, useState } from 'react';
import { Button } from '../components/button';
import { Glass } from '../components/glass';
import { Input } from '../components/input';
import { Select } from '../components/select';
import { usePageData, useUiContext } from '../context/page-data';
import { i18n } from '../service/i18n';
import { DomainManageLayout } from './domain-manage-layout';
import './domain_join_applications.css';

interface JoinSettings {
  method?: number;
  role?: string;
  group?: string;
  expire?: string | number | Date | null;
  code?: string;
}

export default function DomainJoinApplications() {
  const { args } = usePageData();
  const ui = useUiContext();
  const settings = (args.joinSettings || null) as JoinSettings | null;
  const roles = Array.isArray(args.rolesWithText) ? args.rolesWithText as [string, string][] : [];
  const expirations = args.expirations && typeof args.expirations === 'object' ? Object.entries(args.expirations as Record<string, string>) : [];
  const [method, setMethod] = useState(Number(settings?.method ?? 0));
  const defaultExpire = expirations.some(([value]) => value === '0') ? '0' : expirations[0]?.[0] || '';
  const joinUrl = useMemo(() => {
    const prefix = String(args.url_prefix || window.location.origin + '/');
    return `${prefix}d/${encodeURIComponent(String(ui.domainId || 'system'))}/domain/join`;
  }, [args.url_prefix, ui.domainId]);

  return (
    <DomainManageLayout>
      <div className="domain-join">
        {settings ? (
          <Glass className="domain-panel"><h2>{i18n('Information')}</h2>
            <p>{i18n('User can join this domain by visiting the following URL')}:</p>
            <code>{joinUrl}</code>
            {settings.method === 2 && settings.code ? <><p>{i18n('Or, with automatically filled invitation code')}:</p><code>{joinUrl}?code={encodeURIComponent(settings.code)}</code></> : null}
            {settings.expire ? <p>{i18n('The link will expire at {0}', new Date(settings.expire).toLocaleString())}</p> : null}
          </Glass>
        ) : null}
        {roles.length <= 1 ? <div role="alert">{i18n("The 'default' role applies to ALL REGISTERED USER. You may want to create a new role in 'Manage Role' page.")}</div> : null}
        <Glass className="domain-panel"><h2>{i18n('Settings')}</h2>
          <form method="post" action={window.location.href} data-settings-save-form>
            <label>
              <span>{i18n('Method')}</span>
              <Select
                name="method"
                value={String(method)}
                onValueChange={(value) => setMethod(Number(value))}
                items={[
                  { value: '0', label: i18n('No user is allowed to join this domain') },
                  { value: '1', label: i18n('Any user is allowed to join this domain') },
                  { value: '2', label: i18n('Any user is allowed to join this domain with an invitation code') },
                ]}
              />
            </label>
            <label>
              <span>{i18n('Role Assignment')}</span>
              <Select
                name="role"
                defaultValue={settings?.role || roles[0]?.[0] || ''}
                disabled={method === 0}
                items={roles.map(([value, label]) => ({ value, label: i18n(label) }))}
              />
              <small>{i18n('The role to assign when user joining the domain.')}</small>
            </label>
            <label>
              <span>{i18n('Expire')}</span>
              <Select
                name="expire"
                defaultValue={defaultExpire}
                disabled={method === 0}
                items={expirations.map(([value, label]) => ({ value, label: i18n(label) }))}
              />
              <small>{i18n('User will no longer be allowed to join the domain after expiration.')}</small>
            </label>
            <label>
              <span>{i18n('Invitation Code')}</span>
              <Input name="invitationCode" defaultValue={settings?.code || ''} disabled={method !== 2} />
              <small>{i18n('The invitation code must contain only letters and numbers and be no longer than 64 characters.')}</small>
            </label>
            <div data-settings-save-control><Button type="submit" variant="filled">{i18n('Update Settings')}</Button></div>
          </form>
        </Glass>
      </div>
    </DomainManageLayout>
  );
}
