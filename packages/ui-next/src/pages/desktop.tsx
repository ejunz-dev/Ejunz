import { Fragment, type ReactNode } from 'react';
import { usePageData } from '../context/page-data';
import { Button } from '../components/button';
import { useBuildUrl } from '../hooks/use-build-url';
import { i18n } from '../service/i18n';
import './desktop.css';

type Udict = Record<string, { uname?: string }>;
type BuildUrl = ReturnType<typeof useBuildUrl>;

const text = (value: unknown) => String(value ?? '');
const formatTime = (value: unknown) => {
  if (!value) return '';
  const date = new Date(String(value));
  return Number.isNaN(+date) ? '' : date.toLocaleString();
};
const userName = (udict: Udict, uid?: number) => (uid == null ? '' : udict[String(uid)]?.uname || `#${uid}`);

function Card({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <section className="uix-card">
      <header className="uix-card__header">
        <h2>{title}</h2>
        {description ? <span className="uix-muted">{description}</span> : null}
      </header>
      <div className="uix-card__body">{children}</div>
    </section>
  );
}

function StatTriple({ value }: { value?: { nodes?: number; cards?: number; problems?: number } }) {
  const parts = [value?.nodes ?? 0, value?.cards ?? 0, value?.problems ?? 0];
  const colors = ['#60a5fa', '#4ade80', '#fbbf24'];
  return (
    <span className="uix-triple">
      {parts.map((part, i) => (
        <Fragment key={i}>
          {i ? <span className="uix-muted"> / </span> : null}
          <span style={{ color: colors[i] }}>{part}</span>
        </Fragment>
      ))}
    </span>
  );
}

function AccessGate({ payload, children, buildUrl }: { payload: any; children: ReactNode; buildUrl: BuildUrl }) {
  if (payload?.needLogin || payload?.needJoinDomain) {
    const login = payload.needLogin;
    const route = login ? 'user_login' : 'domain_join';
    const label = login ? i18n('Login') : i18n('Join Domain');
    return (
      <div className="uix-gate">
        <p className="uix-muted">{i18n(login ? 'Please login to view' : 'Please join the domain to view')}</p>
        <Button variant="filled" onClick={() => window.location.assign(buildUrl(route))}>{label}</Button>
      </div>
    );
  }
  return children;
}

function Ranking({ title, payload, udict }: { title: string; payload: any; udict: Udict }) {
  const rows = payload?.rows;
  if (!Array.isArray(rows) || !rows.length) return null;
  return (
    <Card title={title}>
      <div className="uix-rank uix-rank--head uix-muted">
        <span>{i18n('User')}</span>
        <span style={{ textAlign: 'center' }}>N / C / P</span>
        <span style={{ textAlign: 'right' }}>{i18n('Rating')}</span>
      </div>
      {rows.map((row: any) => {
        const rating = Number(row.rating ?? 1);
        const color = rating > 1 ? '#4ade80' : rating < 1 ? '#f87171' : 'inherit';
        return (
          <div className="uix-rank" key={row.uid}>
            <span className="uix-rank__user">
              {row.rank != null ? <span className="uix-muted">{row.rank}. </span> : null}
              {userName(udict, row.uid)}
            </span>
            <span style={{ textAlign: 'center' }}><StatTriple value={row} /></span>
            <span style={{ textAlign: 'right', fontWeight: 600, color }}>{rating.toFixed(2)}</span>
          </div>
        );
      })}
    </Card>
  );
}

function groupNodes(value: unknown): [string, any[]][] {
  if (!value || typeof value !== 'object') return [];
  const group = (items: any[]) => {
    const groups = new Map<string, any[]>();
    for (const node of items) {
      const key = text(node?.content || i18n('Other'));
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(node);
    }
    return [...groups.entries()];
  };
  if (Array.isArray(value)) return group(value);
  const entries = Object.entries(value as Record<string, any>);
  if (entries.length && entries.every(([, item]) => Array.isArray(item))) return entries as [string, any[]][];
  return group(entries.map(([, item]) => item));
}

function ItemLink({ to, params, title, meta, buildUrl }: { to: string; params?: Record<string, string>; title: string; meta?: string; buildUrl: BuildUrl }) {
  return (
    <a className="uix-list-item" href={buildUrl(to, params)}>
      <span>{title}</span>
      {meta ? <span className="uix-muted">{meta}</span> : null}
    </a>
  );
}

function renderSection(name: string, payload: unknown, udict: Udict, domain: { bulletin?: string }, buildUrl: BuildUrl): ReactNode {
  if (name === 'hitokoto') return <Card title={i18n('Hitokoto')}><p className="uix-hitokoto">{i18n('A little inspiration for today.')}</p></Card>;
  if (name === 'suggestion') return <Card title={i18n('Recommended')}><p className="uix-muted">{i18n('Recommended resources will appear here.')}</p></Card>;
  if (name === 'mcp-sessions' || name === 'mcp-requests') {
    return payload ? <Card title={i18n(name === 'mcp-sessions' ? 'MCP Sessions' : 'MCP Requests')}><pre className="uix-payload">{text(JSON.stringify(payload, null, 2))}</pre></Card> : null;
  }
  if (name === 'bulletin') {
    return domain.bulletin ? <Card title={i18n('Bulletin')}><div className="uix-bulletin">{domain.bulletin}</div></Card> : null;
  }
  if (name === 'error') return <div className="nodes-desktop-widget-error" role="alert"><strong>{i18n('Request failed')}</strong><div>{text(payload)}</div></div>;
  if (name === 'base') {
    const items = Array.isArray(payload) ? payload : [];
    if (!items.length) return null;
    return <Card title={i18n('Recent Bases')}><div className="uix-list">{items.map((item: any) => <ItemLink key={item.docId} to="base_detail" params={{ docId: String(item.docId) }} title={item.title || i18n('Untitled')} meta={formatTime(item.updateAt)} buildUrl={buildUrl} />)}</div></Card>;
  }
  if (name === 'checkin' && payload) {
    const data = payload as any;
    return (
      <Card title={i18n('Check-in Days')} description={data.userUname ? text(data.userUname) : undefined}>
        <AccessGate payload={data} buildUrl={buildUrl}>
          <div className="uix-checkin">
            <span className="uix-stat"><a href={data.learnUrl || '#'}><strong>{data.learnDays ?? 0}</strong></a><span className="uix-muted"> {i18n('days')}</span></span>
            {data.learnTodayDone ? <span className="uix-ok">{i18n('Checked in')}</span> : <span className="uix-muted">{i18n('{0} more cards to go', data.learnTodayRemaining)}</span>}
          </div>
        </AccessGate>
      </Card>
    );
  }
  if (name === 'today_domain_stats' && payload) {
    const data = payload as any;
    return (
      <Card title={i18n("Today's domain activity")} description={data.date ? `UTC ${text(data.date)}` : undefined}>
        <AccessGate payload={data} buildUrl={buildUrl}>
          <div className="uix-kv"><span>{i18n('Content contribution')}</span><StatTriple value={data.contribution} /></div>
          <div className="uix-kv"><span>{i18n('Learning consumption')}</span><StatTriple value={data.consumption} /></div>
        </AccessGate>
      </Card>
    );
  }
  if (name === 'discussion') {
    const docs = Array.isArray(payload) && Array.isArray(payload[0]) ? payload[0] : [];
    if (!docs.length) return null;
    return <Card title={i18n('Discussion')}><div className="uix-list">{docs.map((item: any) => <ItemLink key={item.docId} to="discussion_detail" params={{ did: String(item.docId) }} title={item.title || i18n('Untitled')} meta={`${item.nReply != null ? `${item.nReply} replies · ` : ''}${userName(udict, item.owner)}`} buildUrl={buildUrl} />)}</div><a className="uix-more" href={buildUrl('discussion_main')}>{i18n('More')} →</a></Card>;
  }
  if (name === 'contribution_ranking') return <Ranking title={i18n('Contribution ranking')} payload={payload} udict={udict} />;
  if (name === 'consumption_ranking') return <Ranking title={i18n('Consumption ranking')} payload={payload} udict={udict} />;
  if (name === 'discussion_nodes') {
    const groups = groupNodes(payload);
    return <Card title={i18n('Discussion Nodes')}>{groups.map(([category, nodes]) => <div className="uix-nodegroup" key={category}><div className="uix-nodegroup__title">{category}</div><div className="uix-chips">{nodes.map((node: any, index: number) => { const nodeId = String(node?.docId ?? node?._id ?? ''); return nodeId ? <a className="uix-chip" href={buildUrl('discussion_node', { type: 'node', name: nodeId })} key={`${nodeId}-${index}`}>{nodeId}</a> : null; })}</div></div>)}</Card>;
  }
  return <div className="nodes-desktop-widget-error" role="alert">{i18n('Unknown desktop widget: {0}', name)}</div>;
}

export default function Desktop() {
  const { args } = usePageData();
  const buildUrl = useBuildUrl();
  const columns = Array.isArray(args.desktopColumns) ? args.desktopColumns : [];
  const udict = (args.udict || {}) as Udict;
  const domain = (args.domain || {}) as { bulletin?: string };
  return (
    <main className="nodes-desktop-main">
      <div className="nodes-desktop-columns">
        {columns.map((column: any, i: number) => (
          <div key={i} className="nodes-desktop-column" style={{ gridColumn: `span ${column.width || 12}` }}>
            {(column.sections || []).map(([name, payload]: [string, unknown], j: number) => (
              <div className="nodes-desktop-widget" key={j}>{renderSection(name, payload, udict, domain, buildUrl)}</div>
            ))}
          </div>
        ))}
      </div>
    </main>
  );
}
