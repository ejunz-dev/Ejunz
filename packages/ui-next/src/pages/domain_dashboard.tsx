import MarkdownIt from 'markdown-it';
import { Button } from '../components/button';
import { Glass } from '../components/glass';
import { usePageData, useUserContext } from '../context/page-data';
import { i18n } from '../service/i18n';
import { DomainManageLayout } from './domain-manage-layout';

const markdown = new MarkdownIt({ html: false, breaks: true, linkify: true });

interface DomainInfo {
  _id?: string;
  name?: string;
  bulletin?: string;
  avatarUrl?: string;
}

interface OwnerInfo {
  _id?: number | string;
  uname?: string;
  avatarUrl?: string;
}

export default function DomainDashboard() {
  const { args } = usePageData();
  const user = useUserContext();
  const domain = (args.domain || {}) as DomainInfo;
  const owner = args.owner as OwnerInfo | null;
  const canDelete = owner?._id != null && String(owner._id) === String(user._id);
  const bulletin = typeof domain.bulletin === 'string' ? domain.bulletin : '';
  const bulletinHtml = bulletin ? markdown.render(bulletin) : '';

  return (
    <DomainManageLayout>
      <div>
      {bulletinHtml ? (
        <Glass><h2>{domain.name || i18n('Domain')}</h2>
          <div dangerouslySetInnerHTML={{ __html: bulletinHtml }} />
        </Glass>
      ) : null}
      <Glass><h2>{i18n('Information')}</h2>
        <div>
          <h1>{i18n('Information')}</h1>
          <form method="post">
            <input type="hidden" name="operation" value="init_discussion_node" />
            <Button type="submit" variant="filled">⚒ {i18n('Init Discussion Nodes')}</Button>
          </form>
        </div>
        <dl>
          <dt>{i18n('Avatar')}</dt>
          <dd><img src={domain.avatarUrl || '/img/team_avatar.png'} alt="" width="32" height="32" /></dd>
          <dt>{i18n('Name')}</dt>
          <dd>{domain.name || domain._id || ''}</dd>
          <dt>{i18n('Owner')}</dt>
          <dd>
            {owner ? <><img src={owner.avatarUrl || '/img/avatar.png'} alt="" width="24" height="24" />{owner.uname || `#${owner._id}`}</> : i18n('Unknown')}
          </dd>
        </dl>
      </Glass>
      {canDelete ? (
        <Glass><h2>{i18n('Delete Domain')}</h2>
          <form method="post" onSubmit={(event) => {
            if (!window.confirm(i18n('Are you sure you want to delete this domain?'))) event.preventDefault();
          }}>
            <input type="hidden" name="operation" value="delete" />
            <Button type="submit" variant="filled">{i18n('Delete Domain')}</Button>
          </form>
        </Glass>
      ) : null}
      </div>
    </DomainManageLayout>
  );
}
