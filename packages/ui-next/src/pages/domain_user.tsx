import { useCallback, useMemo, useState } from 'react';
import { AutoComplete } from '../components/autocomplete';
import { Checkbox } from '../components/checkbox';
import { Button } from '../components/button';
import { Glass } from '../components/glass';
import { Select } from '../components/select';
import { usePageData, useUiContext, useUserContext } from '../context/page-data';
import { i18n } from '../service/i18n';
import { DomainManageLayout } from './domain-manage-layout';
import { searchDomainUsers } from './domain-management-api';
import './domain_user.css';

interface User {
  _id: number;
  uname?: string;
  avatarUrl?: string;
  role: string;
  join?: boolean;
}

interface Role {
  _id: string;
}

export default function DomainUser() {
  const { args } = usePageData();
  const currentUser = useUserContext();
  const ui = useUiContext();
  const domainId = String(ui.domainId || 'system');
  const queryUsers = useCallback((query: string) => searchDomainUsers(domainId, query), [domainId]);
  const roles = Array.isArray(args.roles) ? args.roles as Role[] : [];
  const roleNames = roles.map((role) => role._id).filter((role) => role !== 'guest');
  const groups = args.rudocs && typeof args.rudocs === 'object' ? args.rudocs as Record<string, User[]> : {};
  const [selected, setSelected] = useState<number[]>([]);
  const [assignRole, setAssignRole] = useState(roleNames.find((role) => role !== 'root') || 'default');
  const [newUids, setNewUids] = useState<string[]>([]);
  const [error, setError] = useState('');
  const canForceJoin = Boolean(args.canForceJoin);
  const users = useMemo(() => Object.entries(groups).flatMap(([role, items]) => (Array.isArray(items) ? items : []).map((item) => ({ ...item, role: item.role || role }))), [groups]);

  function toggle(uid: number) {
    setSelected((current) => current.includes(uid) ? current.filter((item) => item !== uid) : [...current, uid]);
  }

  const parsedNewUids = [...new Set(newUids.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0))];

  return (
    <DomainManageLayout>
      <div className="domain-users">
        {error ? <div role="alert">{error}</div> : null}
        <Glass className="domain-panel"><h2>{i18n('Users')}</h2>
          <form method="post" action={window.location.href}>
            <input type="hidden" name="operation" value="set_users" />
            <input type="hidden" name="role" value={assignRole} />
            {parsedNewUids.map((uid) => <input key={uid} type="hidden" name="uids" value={uid} />)}
            {canForceJoin ? <input type="hidden" name="join" value="true" /> : null}
            <div>
              <AutoComplete
                label={i18n('Add User')}
                selected={newUids}
                query={queryUsers}
                placeholder={i18n('Search users by name or ID')}
                onSelect={(uid) => setNewUids((current) => current.includes(uid) ? current : [...current, uid])}
                onRemove={(uid) => setNewUids((current) => current.filter((item) => item !== uid))}
              />
            </div>
            <label>
              <span>{i18n('Role')}</span>
              <Select value={assignRole} onValueChange={setAssignRole} items={roleNames.map((role) => ({ value: role, label: role }))} />
            </label>
            {canForceJoin ? <span>{i18n('Added users will be joined to this domain.')}</span> : null}
            <Button type="submit" variant="filled" disabled={!parsedNewUids.length}>{i18n('Add User')}</Button>
          </form>
          <form method="post" action={window.location.href} onSubmit={(event) => {
            setError('');
            const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
            if (!selected.length) {
              event.preventDefault();
              setError(i18n('Please select at least one user to perform this operation.'));
            } else if (submitter?.value === 'kick' && !window.confirm(i18n('Confirm removing the selected users? Their account will not be deleted and they will be with the default role.'))) {
              event.preventDefault();
            }
          }}>
            <div>
              <table>
                <thead><tr><th>{i18n('Select')}</th><th>{i18n('User ID')}</th><th>{i18n('Username')}</th><th>{i18n('Role')}</th><th>{i18n('Status')}</th></tr></thead>
                {Object.entries(groups).map(([role, members]) => (
                  <tbody key={role}>
                    <tr><th colSpan={5}>{role}</th></tr>
                    {(Array.isArray(members) ? members : []).map((member) => {
                      const isSelf = Number(member._id) === Number(currentUser._id);
                      return (
                        <tr key={member._id}>
                          <td><Checkbox name="uids" value={member._id} checked={selected.includes(Number(member._id))} disabled={isSelf} onCheckedChange={() => toggle(Number(member._id))} /></td>
                          <td>{member._id}</td>
                          <td>{member.uname || `#${member._id}`}</td>
                          <td>{member.role || role}</td>
                          <td>{member.join ? i18n('Joined') : i18n('Not joined yet')}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                ))}
              </table>
            </div>
            <div>
              <Select name="role" value={assignRole} onValueChange={setAssignRole} aria-label={i18n('Role')} items={roleNames.map((role) => ({ value: role, label: role }))} />
              <Button type="submit" name="operation" value="set_users">{i18n('Set Roles for Selected User')}</Button>
              <Button type="submit" name="operation" value="kick" destructive>{i18n('Remove Selected User')}</Button>
            </div>
          </form>
        </Glass>
      </div>
    </DomainManageLayout>
  );
}
