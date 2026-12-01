import { useEffect, useState, type ReactNode } from 'react';
import { i18n } from '../../i18n';
import './mcp-desktop-widgets.css';

type DesktopMcpSession = {
    id: string;
    clientName: string;
    clientVersion: string;
    status: 'active' | 'idle' | 'closed';
    requestCount: number;
    activeRequests: number;
    lastActivityAt: number;
};

type DesktopMcpRequest = {
    id: string;
    sessionId: string;
    method: string;
    rpcMethods: string[];
    rpcIds: string[];
    startedAt: number;
    completedAt?: number;
    durationMs?: number;
    httpStatus?: number;
    status: 'pending' | 'completed' | 'failed';
};

type Snapshot<T> = { items: T[]; asOf: number };
type DesktopWidgetPayload = { initial?: Snapshot<DesktopMcpSession> | Snapshot<DesktopMcpRequest> };
type SessionUpdateMessage = {
    type: 'session_updates';
    asOf: number;
    updates: Array<{ session: DesktopMcpSession }>;
    removedSessionIds: string[];
};

function liveUrl(path: string) {
    const url = new URL(path, window.location.href);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    return url.toString();
}

function timestamp(value: number) {
    return value ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(value) : '';
}

function sessionLabel(status: DesktopMcpSession['status']) {
    return status === 'active' ? i18n('Active') : status === 'closed' ? i18n('Closed') : i18n('Idle');
}

function requestLabel(status: DesktopMcpRequest['status']) {
    return status === 'pending' ? i18n('In progress') : status === 'failed' ? i18n('Failed') : i18n('Completed');
}

function requestMethod(record: DesktopMcpRequest) {
    return record.rpcMethods.join(', ') || record.method;
}

function formatDuration(record: DesktopMcpRequest, now: number) {
    const duration = record.durationMs ?? (record.status === 'pending' ? Math.max(0, now - record.startedAt) : undefined);
    if (duration === undefined) return '';
    return duration < 1000 ? `${Math.round(duration)}ms` : `${(duration / 1000).toFixed(1)}s`;
}

function liveStatus(live: boolean) {
    return <span className={`nodes-desktop-mcp__live${live ? ' is-live' : ''}`}>
        <i aria-hidden="true" />{live ? i18n('Live') : i18n('Connecting to live updates')}
    </span>;
}

function AppCard({ title, count, live, children, empty, emptyMessage }: {
    title: string;
    count: number;
    live: boolean;
    children: ReactNode;
    empty: boolean;
    emptyMessage: string;
}) {
    return <section className="nodes-desktop-mcp">
        <header className="nodes-desktop-mcp__header">
            <div>
                <h2>{title}</h2>
                <span className="nodes-desktop-mcp__count">{count}</span>
            </div>
            <div className="nodes-desktop-mcp__actions">
                {liveStatus(live)}
            </div>
        </header>
        {empty ? <p className="nodes-desktop-mcp__empty">{emptyMessage}</p> : children}
    </section>;
}

export function McpSessionsWidget({ payload }: { payload: unknown }) {
    const initial = (payload as DesktopWidgetPayload | null)?.initial as Snapshot<DesktopMcpSession> | undefined;
    const [sessions, setSessions] = useState(initial?.items ?? []);
    const [live, setLive] = useState(false);

    useEffect(() => {
        let disposed = false;
        let socket: WebSocket | undefined;
        let reconnectTimer: number | undefined;
        const connect = () => {
            if (disposed) return;
            const current = new WebSocket(liveUrl('/api/mcp-sessions-conn'));
            socket = current;
            current.addEventListener('open', () => { if (!disposed) setLive(true); });
            current.addEventListener('message', (event) => {
                if (typeof event.data !== 'string') return;
                if (event.data === 'ping') { current.send('pong'); return; }
                let message: Record<string, unknown>;
                try { message = JSON.parse(event.data) as Record<string, unknown>; }
                catch { return; }
                if (message.type === 'sessions' && Array.isArray(message.items)) {
                    setSessions(message.items as DesktopMcpSession[]);
                    return;
                }
                if (message.type !== 'session_updates' || !Array.isArray(message.updates) || !Array.isArray(message.removedSessionIds)) return;
                const update = message as unknown as SessionUpdateMessage;
                setSessions((currentSessions) => {
                    const next = new Map(currentSessions.map((session) => [session.id, session]));
                    update.removedSessionIds.forEach((id) => next.delete(id));
                    update.updates.forEach(({ session }) => next.set(session.id, session));
                    return [...next.values()].sort((left, right) => right.lastActivityAt - left.lastActivityAt);
                });
            });
            current.addEventListener('close', (event) => {
                if (socket === current) socket = undefined;
                if (disposed) return;
                setLive(false);
                if (event.code !== 4001) reconnectTimer = window.setTimeout(connect, 2000);
            });
            current.addEventListener('error', () => { try { current.close(); } catch { /* close reconnects */ } });
        };
        connect();
        return () => {
            disposed = true;
            window.clearTimeout(reconnectTimer);
            socket?.close();
        };
    }, []);

    const visible = sessions.slice(0, 5);
    const activeCount = sessions.filter((session) => session.status === 'active').length;
    const title = i18n('MCP sessions');
    return <AppCard
        title={title}
        count={sessions.length}
        live={live}
        empty={!sessions.length}
        emptyMessage={i18n('No MCP sessions yet')}
    >
        {activeCount ? <p className="nodes-desktop-mcp__summary">{activeCount} {i18n('Active')}</p> : null}
        <ul className="nodes-desktop-mcp__list">
            {visible.map((session) => <li className="nodes-desktop-mcp__row" key={session.id}>
                <div className="nodes-desktop-mcp__primary">
                    <strong>{session.clientName || i18n('Unknown client')}</strong>
                    <span>{sessionLabel(session.status)} · {session.requestCount} {i18n('requests')}</span>
                </div>
                <time>{timestamp(session.lastActivityAt)}</time>
            </li>)}
        </ul>
    </AppCard>;
}

export function McpRequestsWidget({ payload }: { payload: unknown }) {
    const initial = (payload as DesktopWidgetPayload | null)?.initial as Snapshot<DesktopMcpRequest> | undefined;
    const [records, setRecords] = useState(initial?.items ?? []);
    const [live, setLive] = useState(false);
    const [now, setNow] = useState(Date.now());

    useEffect(() => {
        const timer = window.setInterval(() => setNow(Date.now()), 1000);
        return () => window.clearInterval(timer);
    }, []);

    useEffect(() => {
        let disposed = false;
        let socket: WebSocket | undefined;
        let reconnectTimer: number | undefined;
        const connect = () => {
            if (disposed) return;
            const current = new WebSocket(liveUrl('/api/mcp-records-conn'));
            socket = current;
            current.addEventListener('open', () => { if (!disposed) setLive(true); });
            current.addEventListener('message', (event) => {
                if (typeof event.data !== 'string') return;
                if (event.data === 'ping') { current.send('pong'); return; }
                let message: Record<string, unknown>;
                try { message = JSON.parse(event.data) as Record<string, unknown>; }
                catch { return; }
                if (message.type === 'records' && Array.isArray(message.items)) setRecords(message.items as DesktopMcpRequest[]);
            });
            current.addEventListener('close', (event) => {
                if (socket === current) socket = undefined;
                if (disposed) return;
                setLive(false);
                if (event.code !== 4001) reconnectTimer = window.setTimeout(connect, 2000);
            });
            current.addEventListener('error', () => { try { current.close(); } catch { /* close reconnects */ } });
        };
        connect();
        return () => {
            disposed = true;
            window.clearTimeout(reconnectTimer);
            socket?.close();
        };
    }, []);

    const requests = records.filter((record) => !(record.method === 'GET' && record.rpcMethods.length === 0));
    const visible = requests.slice(0, 5);
    const title = i18n('MCP Requests');
    return <AppCard
        title={title}
        count={requests.length}
        live={live}
        empty={!requests.length}
        emptyMessage={i18n('No MCP requests yet')}
    >
        <ul className="nodes-desktop-mcp__list">
            {visible.map((record) => <li className="nodes-desktop-mcp__row" key={record.id}>
                <div className="nodes-desktop-mcp__primary">
                    <strong>{requestMethod(record)}</strong>
                    <span>{requestLabel(record.status)}{record.httpStatus ? ` · HTTP ${record.httpStatus}` : ''}</span>
                </div>
                <time>{formatDuration(record, now) || timestamp(record.startedAt)}</time>
            </li>)}
        </ul>
    </AppCard>;
}
