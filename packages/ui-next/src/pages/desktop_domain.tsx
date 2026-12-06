import { useState } from 'react';
import { Button } from '../components/button';
import { Glass } from '../components/glass';
import { usePageData, useUserContext } from '../context/page-data';
import { useBuildUrl } from '../hooks/use-build-url';
import { i18n } from '../service/i18n';
import './desktop_domain.css';

interface Domain {
  _id: string;
  name?: string;
  avatarUrl?: string;
  owner?: number | string;
}

export default function DesktopDomain() {
  const { args } = usePageData();
  const user = useUserContext();
  const buildUrl = useBuildUrl();
  const [busy, setBusy] = useState<string | null>(null);
  const domains = Array.isArray(args.ddocs) ? args.ddocs as Domain[] : [];
  const roles = args.role || {};
  const canManage = args.canManage || {};
  const [pinnedDomains, setPinnedDomains] = useState(() => new Set<string>(Array.isArray(args.pinnedDomains) ? args.pinnedDomains : []));

  async function submitOperation(domainId: string, operation: 'star' | 'unstar' | 'leave') {
    if (busy) return;
    setBusy(domainId);
    const form = new URLSearchParams({ operation, id: domainId });
    if (operation === 'star' || operation === 'unstar') form.set('star', String(operation === 'star'));
    try {
      const response = await fetch(buildUrl('desktop_domain'), {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form,
      });
      if (!response.ok) throw new Error(`Request failed: ${response.status}`);
      if (operation === 'leave') window.location.reload();
      else setPinnedDomains((current) => {
        const next = new Set(current);
        if (operation === 'star') next.add(domainId);
        else next.delete(domainId);
        return next;
      });
    } catch (error) {
      console.error('[Ejunz] Failed to update domain membership:', error);
    } finally {
      setBusy(null);
    }
  }

  return (
    <main className="domain-switcher">
      <header className="domain-switcher__heading">
        <div><p>{i18n('Your workspaces')}</p><h1>{i18n('My Domains')}</h1></div>
        <div className="domain-switcher__tools">
          {args.canCreate ? <Button variant="filled" onClick={() => window.location.assign(buildUrl('desktop_domain_create'))}>＋ {i18n('Create Domain')}</Button> : null}
          {args.canJoin ? <Button onClick={() => window.location.assign(buildUrl('domain_join'))}>＋ {i18n('Join Domain')}</Button> : null}
        </div>
      </header>
      <Glass className="domain-switcher__panel">
        <a className="domain-switcher__help" href={buildUrl('wiki_help', {}, { anchor: 'domain' })}>ⓘ {i18n("What's domain?")}</a>
        <div className="domain-switcher__table-wrap">
          <table>
            <thead>
              <tr>
                <th aria-label={i18n('Avatar')} />
                <th>{i18n('Name')} ({i18n('ID')})</th>
                <th>{i18n('My Role')}</th>
                <th>{i18n('Action')}</th>
              </tr>
            </thead>
            <tbody>
              {domains.map((domain) => {
                const id = String(domain._id);
                const pinned = pinnedDomains.has(id);
                const visitHref = id === 'system' ? '/' : buildUrl('desktop', { domainId: id });
                const manageHref = id === 'system' ? buildUrl('domain_dashboard') : buildUrl('domain_dashboard', { domainId: id });
                return (
                  <tr key={id}>
                    <td><img src={domain.avatarUrl || '/img/team_avatar.png'} alt="" width="32" height="32" /></td>
                    <td>
                      <Button
                        type="button"
                        size="sm"
                        variant={pinned ? 'filled' : 'glass'}
                        aria-label={pinned ? i18n('Unpin') : i18n('Pin')}
                        title={pinned ? i18n('Unpin') : i18n('Pin')}
                        disabled={busy === id}
                        onClick={() => void submitOperation(id, pinned ? 'unstar' : 'star')}
                      >★</Button>
                      <span>{domain.name || id} <span>({id})</span></span>
                    </td>
                    <td>{roles[id] || 'default'}</td>
                    <td>
                      <a href={visitHref}>{i18n('Visit')}</a>
                      {canManage[id] ? <><span aria-hidden> · </span><a href={manageHref}>{i18n('Manage')}</a></> : null}
                      {id !== 'system' && String(domain.owner) !== String(user._id) ? (
                        <><span aria-hidden> · </span><Button size="sm" type="button" disabled={busy === id} onClick={() => void submitOperation(id, 'leave')}>{i18n('Leave')}</Button></>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
              {!domains.length ? <tr><td colSpan={4}>{i18n('No domains')}</td></tr> : null}
            </tbody>
          </table>
        </div>
      </Glass>
    </main>
  );
}
