import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { Button } from '../components/button';
import { Dialog } from '../components/dialog';
import { Symbol } from '../components/symbol';
import { Input } from '../components/input';
import { SearchField } from '../components/search-field';
import { Spinner } from '../components/spinner';
import {
  Sidebar, SidebarContent, SidebarGroup, SidebarGroupContent, SidebarHeader,
  SidebarInset, SidebarMenu, SidebarMenuAction, SidebarMenuButton, SidebarMenuItem,
  SidebarMenuSub, SidebarMenuSubButton, SidebarMenuSubItem, SidebarProvider, SidebarTrigger,
} from '../components/sidebar';
import { i18n } from '../service/i18n';
import { ChatView, ConversationRoot, DetailsPanel, SessionActivityRow, StateDot, TrajectoryView, activityFromEvent, eventsToMessages, latestActivityPreview, latestHistoryError, mergeActivityPreview, userActivityPreview, usePageData } from '../api';
import type { ChatMessage, HistoryEntry, SessionActivityPreview, SessionEvent, StateDotState } from '../api';
import './groupspace.css';

type Team = { id: string; name: string; parentId?: string | null; order?: number };
type Agent = { id: string; name: string; teamId?: string | null; model?: { provider?: string; model?: string }; context?: string; groupContext?: string; teamContext?: string; updatedAt?: number };
type Runtime = { id: string; name: string; nodeId?: string; provider?: string; model?: string; state?: string };
type Session = { sessionId: string; runtimeId: string; agentId?: string; title?: string; projections?: { values?: Record<string, unknown> }; blank?: boolean; running?: boolean; updatedAt?: number; createdAt?: number };
type HistoryEvent = { type?: string; seq?: number; time?: number; data?: Record<string, unknown>; [key: string]: unknown };
type Selection = { kind: 'team' | 'agent' | 'session' | 'draft'; id: string; runtimeId?: string } | null;
type AgentTab = 'model' | 'host' | 'permissions';

const ROOT_TEAM_ID = 'harness-root';
const TREE_WIDTH_KEY = 'ejunz-groupspace-tree-width';
const TREE_COLLAPSED_KEY = 'ejunz-groupspace-tree-collapsed';
const jsonHeaders = { 'Content-Type': 'application/json' };
const composerGlassStyle = {
  '--lg-glass-depth': 0.55,
  '--lg-glass-bend': 1.7,
  '--lg-glass-dispersion': 1.4,
  '--lg-glass-zoom': 1.29,
  '--lg-blur': '10.0px',
  '--lg-filter': 'saturate(1)',
  '--lg-glass': 'rgb(255 255 255 / 0.03)',
  '--lg-rim-shine': 0.8,
} as CSSProperties;

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: 'same-origin', ...init, headers: { ...jsonHeaders, ...init?.headers } });
  const body = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok || body.error) throw new Error(body.error || `${i18n('Request failed')}: ${response.status}`);
  return body;
}

async function runtimeRpc<T>(runtime: Runtime, method: string, payload: Record<string, unknown> = {}): Promise<T> {
  const response = await api<{ result?: { ok?: boolean; value?: T }; error?: { message?: string } }>('/api/agent/rpc', {
    method: 'POST',
    body: JSON.stringify({ runtimeId: runtime.id, ...(runtime.nodeId ? { nodeId: runtime.nodeId } : {}), method, payload }),
  });
  if (!response.result?.ok) throw new Error(response.error?.message || i18n('Agent request failed'));
  return response.result.value as T;
}

function normalizeHistory(events: unknown[] = []): HistoryEvent[] {
  return events.flatMap((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return [];
    const record = item as Record<string, unknown>;
    const event = record.event && typeof record.event === 'object' && !Array.isArray(record.event) ? record.event as Record<string, unknown> : record;
    if (typeof event.type !== 'string') return [];
    return [{ ...event, ...(record.runtimeId === undefined ? {} : { runtimeId: record.runtimeId }), ...(record.host === undefined ? {} : { host: record.host }) } as HistoryEvent];
  });
}

function toHistoryEntries(events: HistoryEvent[]): HistoryEntry[] {
  return events.flatMap((event, index) => typeof event.type === 'string' ? [{
    event: {
      ...event,
      type: event.type,
      seq: typeof event.seq === 'number' ? event.seq : index,
      time: typeof event.time === 'number' ? event.time : 0,
      data: event.data || {},
    } as SessionEvent,
    ...(typeof event.runtimeId === 'string' ? { runtimeId: event.runtimeId } : {}),
    ...(typeof event.host === 'string' ? { host: event.host } : {}),
  }] : []);
}

function mergeEvents(current: HistoryEvent[], incoming: HistoryEvent[]): HistoryEvent[] {
  const events = new Map<string, HistoryEvent>();
  for (const event of [...current, ...incoming]) {
    const key = typeof event.seq === 'number' ? `seq:${event.seq}` : JSON.stringify([event.type, event.time, event.data]);
    events.set(key, event);
  }
  return [...events.values()].sort((a, b) => (a.time || 0) - (b.time || 0) || (a.seq || 0) - (b.seq || 0));
}

function titleOf(session: Session): string {
  const projected = session.projections?.values?.title;
  const title = session.title || (typeof projected === 'string' ? projected : '');
  return title.trim() || (session.blank ? i18n('New session') : `${i18n('Session')} ${session.sessionId.slice(-8)}`);
}

function sessionKey(runtimeId: string, id: string): string {
  return `${runtimeId}:${id}`;
}

function sessionState(session: Session, error?: string, waitingForAnswer = false): StateDotState {
  if (error) return 'error';
  if (waitingForAnswer) return 'warning';
  return session.running ? 'ongoing' : 'done';
}

export default function Groupspace() {
  const { args } = usePageData();
  const dark = args.UserContext?.theme === 'dark';
  const [teams, setTeams] = useState<Team[]>([]);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [runtimes, setRuntimes] = useState<Runtime[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [history, setHistory] = useState<HistoryEvent[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [activityPreviews, setActivityPreviews] = useState<Record<string, SessionActivityPreview>>({});
  const [sessionErrors, setSessionErrors] = useState<Record<string, string>>({});
  const [waitingForAnswer, setWaitingForAnswer] = useState<Record<string, boolean>>({});
  const [conversationView, setConversationView] = useState<'chat' | 'trajectory'>('chat');
  const [selectedTool, setSelectedTool] = useState<ChatMessage | null>(null);
  const [selection, setSelection] = useState<Selection>(null);
  const [activeTeamId, setActiveTeamId] = useState(ROOT_TEAM_ID);
  const [expandedTeams, setExpandedTeams] = useState<Set<string>>(() => new Set([ROOT_TEAM_ID]));
  const [treeWidth, setTreeWidth] = useState(() => {
    try { return Math.max(160, Math.min(720, Number(localStorage.getItem(TREE_WIDTH_KEY)) || 300)); }
    catch { return 300; }
  });
  const [treeCollapsed, setTreeCollapsed] = useState(() => {
    try { return localStorage.getItem(TREE_COLLAPSED_KEY) === 'true'; }
    catch { return false; }
  });
  const [narrowLayout, setNarrowLayout] = useState(false);
  const [narrowTreeOpen, setNarrowTreeOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<AgentTab>('model');
  const [dialogKind, setDialogKind] = useState<'team' | 'agent' | 'rename-team' | 'delete' | null>(null);
  const [dialogValue, setDialogValue] = useState('');
  const [editingTeamId, setEditingTeamId] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<Selection>(null);
  const [composer, setComposer] = useState('');
  const [resizing, setResizing] = useState<{ pointerId: number; startX: number; width: number } | null>(null);
  const layoutRef = useRef<HTMLDivElement>(null);
  const treeOpen = narrowLayout ? narrowTreeOpen : !treeCollapsed;
  const treePreferencesLoaded = useRef(false);
  const selectionRestored = useRef(false);
  const skipSelectionUrlSync = useRef(false);
  const selectionRef = useRef(selection);
  const historySelectionKey = useRef<string | null>(null);
  const mountedRef = useRef(false);
  const historyPreviewAttempted = useRef(new Set<string>());
  selectionRef.current = selection;

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    const element = layoutRef.current;
    if (!element) return undefined;
    const update = () => setNarrowLayout(element.clientWidth < 620);
    update();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', update);
      return () => window.removeEventListener('resize', update);
    }
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const refresh = useCallback(async () => {
    setError('');
    try {
      const [teamResult, agentResult, runtimeResult] = await Promise.all([
        api<{ items: Team[] }>('/api/teams'),
        api<{ items: Agent[] }>('/api/agents'),
        api<{ items: Runtime[] }>('/api/runtimes'),
      ]);
      const nextTeams = teamResult.items?.length ? teamResult.items : [{ id: ROOT_TEAM_ID, name: 'Ejunz Template', parentId: null }];
      const nextAgents = agentResult.items || [];
      const nextRuntimes = runtimeResult.items || [];
      const listed = await Promise.all(nextRuntimes.map(async (runtime) => {
        try {
          const result = await runtimeRpc<{ items?: Session[] }>(runtime, 'session.list');
          return (result.items || []).map((session) => ({ ...session, runtimeId: runtime.id }));
        } catch { return []; }
      }));
      setTeams(nextTeams);
      setAgents(nextAgents);
      setRuntimes(nextRuntimes);
      setSessions(listed.flat());
      if (!treePreferencesLoaded.current) {
        setExpandedTeams((current) => new Set([...current, ...nextTeams.map((team) => team.id), ...nextAgents.map((agent) => `agent:${agent.id}`)]));
      }
      setActiveTeamId((current) => nextTeams.some((team) => team.id === current) ? current : ROOT_TEAM_ID);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    let live = true;
    let socket: WebSocket | undefined;
    let reconnectTimer: number | undefined;
    let refreshTimer: number | undefined;
    const refreshTree = () => {
      window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => { if (live) void refresh(); }, 80);
    };
    const connect = () => {
      if (!live) return;
      const url = new URL('/api/groupspace-conn', window.location.href);
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
      const current = new WebSocket(url.toString());
      socket = current;
      current.addEventListener('message', (event) => {
        if (typeof event.data !== 'string') return;
        if (event.data === 'ping') { current.send('pong'); return; }
        try {
          const message = JSON.parse(event.data) as { type?: string };
          if (message.type === 'groupspace.ready' || message.type === 'groupspace.changed') refreshTree();
        } catch { /* Ignore malformed notifications. */ }
      });
      current.addEventListener('close', (event) => {
        if (socket === current) socket = undefined;
        if (live && event.code !== 4001 && event.code !== 4003) reconnectTimer = window.setTimeout(connect, 2000);
      });
      current.addEventListener('error', () => { try { current.close(); } catch { /* close reconnects */ } });
    };
    connect();
    return () => {
      live = false;
      window.clearTimeout(reconnectTimer);
      window.clearTimeout(refreshTimer);
      socket?.close();
    };
  }, [refresh]);
  useEffect(() => {
    if (treePreferencesLoaded.current || !teams.length) return undefined;
    let live = true;
    void api<{ workspaceTree?: { sidebarWidth?: number; sidebarCollapsed?: boolean; collapsedTeams?: string[]; collapsedAgents?: string[] } }>('/api/preferences/workspace-tree')
      .then(({ workspaceTree }) => {
        if (!live) return;
        treePreferencesLoaded.current = true;
        if (!workspaceTree) return;
        if (typeof workspaceTree.sidebarWidth === 'number') setTreeWidth(Math.max(160, Math.min(720, workspaceTree.sidebarWidth)));
        if (typeof workspaceTree.sidebarCollapsed === 'boolean') setTreeCollapsed(workspaceTree.sidebarCollapsed);
        const collapsed = new Set([...(workspaceTree.collapsedTeams || []), ...(workspaceTree.collapsedAgents || []).map((id) => `agent:${id}`)]);
        setExpandedTeams(new Set([...teams.map((team) => team.id), ...agents.map((agent) => `agent:${agent.id}`)].filter((id) => !collapsed.has(id))));
      })
      .catch(() => { treePreferencesLoaded.current = true; });
    return () => { live = false; };
  }, [agents, teams]);

  useEffect(() => {
    if (selection?.kind !== 'session') {
      historySelectionKey.current = null;
      setHistory([]);
      setHistoryLoading(false);
      return undefined;
    }
    const session = sessions.find((item) => item.sessionId === selection.id && item.runtimeId === selection.runtimeId);
    const runtime = runtimes.find((item) => item.id === selection.runtimeId);
    if (!session || !runtime) {
      historySelectionKey.current = null;
      setHistory([]);
      setHistoryLoading(false);
      return undefined;
    }
    const key = sessionKey(runtime.id, session.sessionId);
    if (historySelectionKey.current !== key) {
      historySelectionKey.current = key;
      setHistory([]);
      setHistoryLoading(true);
    }
    let live = true;
    void runtimeRpc<{ events?: HistoryEvent[] }>(runtime, 'session.history', { sessionId: session.sessionId, maxMessages: 500 })
      .then((result) => {
        if (!live || historySelectionKey.current !== key) return;
        setHistoryLoading(false);
        const events = normalizeHistory(result.events);
        const entries = toHistoryEntries(events);
        const preview = latestActivityPreview(entries);
        if (preview) setActivityPreviews((current) => ({ ...current, [key]: mergeActivityPreview(current[key], preview) }));
        const historyError = latestHistoryError(entries);
        if (historyError !== null) setSessionErrors((current) => ({ ...current, [key]: historyError }));
        setHistory((current) => mergeEvents(current, events));
      })
      .catch((failure) => { if (live) { setHistoryLoading(false); setError(failure instanceof Error ? failure.message : String(failure)); } });
    return () => { live = false; };
  }, [runtimes, selection, sessions]);

  useEffect(() => {
    const sources = runtimes.map((runtime) => {
      const query = new URLSearchParams({ runtimeId: runtime.id });
      if (runtime.nodeId) query.set('nodeId', runtime.nodeId);
      const source = new EventSource(`/api/agent/events?${query}`);
      source.onmessage = (message) => {
        try {
          const frame = JSON.parse(message.data) as { type?: string; sessionId?: string; event?: HistoryEvent };
          if (frame.type !== 'session/event' || !frame.sessionId || !frame.event) return;
          const event = normalizeHistory([frame.event])[0];
          if (!event) return;
          const entry = toHistoryEntries([event])[0];
          if (!entry) return;
          const key = sessionKey(runtime.id, frame.sessionId);
          setActivityPreviews((current) => {
            const preview = activityFromEvent(current[key], entry.event);
            if (!preview) return current;
            const merged = mergeActivityPreview(current[key], preview);
            if (current[key] === merged) return current;
            const next = { ...current, [key]: merged };
            return next;
          });
          const eventType = String(event.type);
          if (['turn/start', 'turn/end', 'turn/error'].includes(eventType)) {
            setSessions((current) => current.map((item) => item.sessionId === frame.sessionId && item.runtimeId === runtime.id ? { ...item, running: eventType === 'turn/start' } : item));
            setSessionErrors((current) => {
              if (eventType === 'turn/start' && current[key] === undefined) return current;
              const next = { ...current };
              if (eventType === 'turn/error') next[key] = typeof entry.event.data === 'object' && entry.event.data && typeof (entry.event.data as Record<string, unknown>).message === 'string' ? String((entry.event.data as Record<string, unknown>).message) : i18n('Turn failed');
              else delete next[key];
              return next;
            });
          }
          if (eventType === 'question/requested' || eventType === 'question/open') setWaitingForAnswer((current) => ({ ...current, [key]: true }));
          if (eventType === 'question/resolved' || eventType === 'question/answered') setWaitingForAnswer((current) => ({ ...current, [key]: false }));
          const selected = selectionRef.current;
          if (selected?.kind === 'session' && selected.id === frame.sessionId && selected.runtimeId === runtime.id && historySelectionKey.current === key) {
            setHistory((current) => mergeEvents(current, [event]));
          }
          if (['turn/end', 'turn/error', 'user/message'].includes(eventType)) void refresh();
        } catch { /* Ignore unrelated or malformed events. */ }
      };
      return source;
    });
    return () => sources.forEach((source) => source.close());
  }, [refresh, runtimes]);

  useEffect(() => {
    const selected = selection?.kind === 'session' ? sessionKey(selection.runtimeId || '', selection.id) : '';
    const candidates = sessions
      .filter((session) => !session.blank && sessionKey(session.runtimeId, session.sessionId) !== selected)
      .sort((left, right) => (right.updatedAt || right.createdAt || 0) - (left.updatedAt || left.createdAt || 0))
      .slice(0, 6);
    let cursor = 0;
    const loadNext = async () => {
      while (cursor < candidates.length) {
        const session = candidates[cursor++];
        if (!session) continue;
        const key = sessionKey(session.runtimeId, session.sessionId);
        if (historyPreviewAttempted.current.has(key)) continue;
        const runtime = runtimes.find((item) => item.id === session.runtimeId);
        if (!runtime) continue;
        historyPreviewAttempted.current.add(key);
        try {
          const result = await runtimeRpc<{ events?: unknown[] }>(runtime, 'session.history', { sessionId: session.sessionId, maxMessages: 1 });
          if (!mountedRef.current) return;
          const entries = toHistoryEntries(normalizeHistory(result.events));
          const preview = latestActivityPreview(entries);
          if (preview) setActivityPreviews((current) => {
            const merged = mergeActivityPreview(current[key], preview);
            if (current[key] === merged) return current;
            const next = { ...current, [key]: merged };
            return next;
          });
          const historyError = latestHistoryError(entries);
          if (historyError !== null) setSessionErrors((current) => ({ ...current, [key]: historyError }));
        } catch { /* Sidebar history previews are optional. */ }
      }
    };
    void Promise.all([loadNext(), loadNext()]);
  }, [runtimes, selection, sessions]);

  const historyEntries = useMemo(() => toHistoryEntries(history), [history]);
  const messages = useMemo(() => eventsToMessages(historyEntries), [historyEntries]);
  const selectedAgent = selection?.kind === 'agent' ? agents.find((agent) => agent.id === selection.id) || null : null;
  const selectedSession = selection?.kind === 'session'
    ? sessions.find((session) => session.sessionId === selection.id && session.runtimeId === selection.runtimeId) || null
    : null;
  const runtimeForSession = selectedSession ? runtimes.find((runtime) => runtime.id === selectedSession.runtimeId) : undefined;
  useEffect(() => { setSelectedTool(null); }, [selectedSession?.runtimeId, selectedSession?.sessionId]);
  useEffect(() => {
    const restore = () => {
      const params = new URLSearchParams(window.location.search);
      const sessionId = params.get('sessionId');
      const agentId = params.get('agentId');
      const session = sessionId ? sessions.find((item) => item.sessionId === sessionId) : undefined;
      const agent = agentId ? agents.find((item) => item.id === agentId) : undefined;
      if (session) setSelection({ kind: 'session', id: session.sessionId, runtimeId: session.runtimeId });
      else if (agent) setSelection({ kind: 'agent', id: agent.id });
      else if (sessionId || agentId) setSelection(null);
    };
    if (!loading && !selectionRestored.current) {
      selectionRestored.current = true;
      skipSelectionUrlSync.current = true;
      restore();
    }
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, [agents, loading, sessions]);
  useEffect(() => {
    if (!selectionRestored.current) return;
    if (skipSelectionUrlSync.current) { skipSelectionUrlSync.current = false; return; }
    const params = new URLSearchParams(window.location.search);
    if (selection?.kind === 'session') {
      params.set('sessionId', selection.id);
      const agentId = sessions.find((session) => session.sessionId === selection.id && session.runtimeId === selection.runtimeId)?.agentId;
      if (agentId) params.set('agentId', agentId); else params.delete('agentId');
    } else if (selection?.kind === 'agent' || selection?.kind === 'draft') {
      params.delete('sessionId');
      params.set('agentId', selection.id);
    } else {
      params.delete('sessionId');
      params.delete('agentId');
    }
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${params.size ? `?${params}` : ''}${window.location.hash}`);
  }, [selection, sessions]);
  useEffect(() => {
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !dialogKind && selection) setSelection(null);
    };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [dialogKind, selection]);
  const filtered = query.trim().toLowerCase();
  const visibleTeams = useMemo(() => teams.filter((team) => !filtered || !team.parentId || team.name.toLowerCase().includes(filtered)
    || agents.some((agent) => (agent.teamId || ROOT_TEAM_ID) === team.id && (agent.name.toLowerCase().includes(filtered) || sessions.some((session) => session.agentId === agent.id && titleOf(session).toLowerCase().includes(filtered))))), [agents, filtered, sessions, teams]);
  const sessionsForAgent = (agentId: string) => sessions.filter((session) => session.agentId === agentId && (!filtered || titleOf(session).toLowerCase().includes(filtered)));
  const agentsForTeam = (teamId: string) => agents.filter((agent) => (agent.teamId || ROOT_TEAM_ID) === teamId
    && (!filtered || agent.name.toLowerCase().includes(filtered) || sessionsForAgent(agent.id).length > 0));
  const teamChildren = (parentId: string) => teams.filter((team) => team.parentId === parentId).sort((a, b) => (a.order || 0) - (b.order || 0));

  function saveTreePreferences(patch: Record<string, unknown>) {
    void api('/api/preferences/workspace-tree', { method: 'PATCH', body: JSON.stringify(patch) })
      .catch((failure) => setError(failure instanceof Error ? failure.message : String(failure)));
  }

  function setExpanded(itemId: string, open: boolean) {
    const next = new Set(expandedTeams);
    if (open) next.add(itemId); else next.delete(itemId);
    setExpandedTeams(next);
    saveTreePreferences({
      collapsedTeams: teams.filter((team) => !next.has(team.id)).map((team) => team.id),
      collapsedAgents: agents.filter((agent) => !next.has(`agent:${agent.id}`)).map((agent) => agent.id),
    });
  }

  function setCollapsed(value: boolean) {
    setTreeCollapsed(value);
    try { localStorage.setItem(TREE_COLLAPSED_KEY, String(value)); } catch { /* Storage can be unavailable. */ }
    saveTreePreferences({ sidebarCollapsed: value });
  }

  function onResizeStart(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || !event.isPrimary || !treeOpen) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setResizing({ pointerId: event.pointerId, startX: event.clientX, width: treeWidth });
  }

  function onResizeMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (!resizing || resizing.pointerId !== event.pointerId) return;
    const max = Math.max(160, Math.min(720, (layoutRef.current?.clientWidth || window.innerWidth) - 200));
    setTreeWidth(Math.max(160, Math.min(max, resizing.width + event.clientX - resizing.startX)));
  }

  function onResizeEnd(event: ReactPointerEvent<HTMLDivElement>) {
    if (!resizing || resizing.pointerId !== event.pointerId) return;
    setResizing(null);
    try { localStorage.setItem(TREE_WIDTH_KEY, String(treeWidth)); } catch { /* Storage can be unavailable. */ }
    saveTreePreferences({ sidebarWidth: treeWidth });
  }

  async function createTeam() {
    if (!dialogValue.trim() || busy) return;
    setBusy(true);
    try {
      await api('/api/teams', { method: 'POST', body: JSON.stringify({ name: dialogValue.trim(), parentId: activeTeamId }) });
      setDialogKind(null);
      setDialogValue('');
      await refresh();
    } catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)); }
    finally { setBusy(false); }
  }

  async function renameTeam() {
    if (!editingTeamId || !dialogValue.trim() || busy) return;
    setBusy(true);
    try {
      await api(`/api/teams/${encodeURIComponent(editingTeamId)}`, { method: 'PATCH', body: JSON.stringify({ name: dialogValue.trim() }) });
      setDialogKind(null);
      setDialogValue('');
      setEditingTeamId('');
      await refresh();
    } catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)); }
    finally { setBusy(false); }
  }

  async function deleteSelected() {
    const target = deleteTarget;
    if (!target || target.kind === 'draft' || busy) return;
    setBusy(true);
    setError('');
    try {
      if (target.kind === 'team') {
        if (target.id === ROOT_TEAM_ID) throw new Error(i18n('The root team cannot be removed.'));
        const result = await api<{ parentId?: string | null }>(`/api/teams/${encodeURIComponent(target.id)}`, { method: 'DELETE' });
        if (activeTeamId === target.id) setActiveTeamId(result.parentId || ROOT_TEAM_ID);
      } else if (target.kind === 'agent') {
        await api(`/api/agents/${encodeURIComponent(target.id)}`, { method: 'DELETE' });
      } else {
        const runtime = runtimes.find((item) => item.id === target.runtimeId);
        if (!runtime) throw new Error(i18n('Runtime not found.'));
        await runtimeRpc(runtime, 'session.delete', { sessionId: target.id });
      }
      setSelection(null);
      setDialogKind(null);
      setDeleteTarget(null);
      await refresh();
    } catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)); }
    finally { setBusy(false); }
  }

  async function createAgent() {
    if (!dialogValue.trim() || busy) return;
    setBusy(true);
    try {
      const result = await api<{ agent: Agent }>('/api/agents', { method: 'POST', body: JSON.stringify({ name: dialogValue.trim(), teamId: activeTeamId }) });
      setDialogKind(null);
      setDialogValue('');
      await refresh();
      setSelection({ kind: 'agent', id: result.agent.id });
    } catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)); }
    finally { setBusy(false); }
  }

  function startSession(agent: Agent) {
    const runtime = runtimes[0];
    if (!runtime) { setError(i18n('No Harness is available.')); return; }
    setComposer('');
    setHistory([]);
    setSelection({ kind: 'draft', id: agent.id, runtimeId: runtime.id });
  }

  async function cancelSession() {
    if (!selectedSession || !runtimeForSession || busy) return;
    setBusy(true);
    try {
      await runtimeRpc(runtimeForSession, 'session.cancel', { sessionId: selectedSession.sessionId });
      await refresh();
    } catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)); }
    finally { setBusy(false); }
  }

  function updateUserActivity(runtimeId: string, sessionId: string, key: string, text: string, status: 'sending' | 'sent' | 'failed') {
    const rowKey = sessionKey(runtimeId, sessionId);
    setActivityPreviews((current) => {
      const preview = userActivityPreview(current[rowKey], key, text, status);
      const merged = mergeActivityPreview(current[rowKey], preview);
      if (current[rowKey] === merged) return current;
      const next = { ...current, [rowKey]: merged };
      return next;
    });
  }

  async function sendMessage(event: FormEvent) {
    event.preventDefault();
    const text = composer.trim();
    if (!text || busy) return;
    setBusy(true);
    setError('');
    let runtime = runtimeForSession;
    let sessionId = selectedSession?.sessionId;
    let createdSession = false;
    try {
      if (!sessionId && selection?.kind === 'draft') {
        runtime = runtimes.find((item) => item.id === selection.runtimeId);
        const agent = agents.find((item) => item.id === selection.id);
        if (!runtime || !agent) throw new Error(i18n('The selected Agent is no longer available.'));
        sessionId = (await runtimeRpc<{ sessionId: string }>(runtime, 'session.create', { agentId: agent.id })).sessionId;
        createdSession = true;
      } else if (!sessionId && selectedAgent) {
        runtime = runtimes[0];
        if (!runtime) throw new Error(i18n('No Harness is available.'));
        sessionId = (await runtimeRpc<{ sessionId: string }>(runtime, 'session.create', { agentId: selectedAgent.id })).sessionId;
        createdSession = true;
      }
      if (runtime && sessionId) {
        const previewKey = `pending-${Date.now()}-${sessionId}`;
        updateUserActivity(runtime.id, sessionId, previewKey, text, 'sending');
        try {
          await runtimeRpc(runtime, 'session.prompt', { sessionId, mode: 'queue', content: [{ type: 'text', text }] });
          updateUserActivity(runtime.id, sessionId, previewKey, text, 'sent');
        } catch (failure) {
          updateUserActivity(runtime.id, sessionId, previewKey, text, 'failed');
          throw failure;
        }
        if (createdSession) {
          await refresh();
          setSelection({ kind: 'session', id: sessionId, runtimeId: runtime.id });
        }
      }
      setComposer('');
    } catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)); }
    finally { setBusy(false); }
  }

  async function saveAgentModel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedAgent || busy) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    try {
      await api(`/api/agents/${encodeURIComponent(selectedAgent.id)}`, { method: 'PATCH', body: JSON.stringify({ model: { provider: String(form.get('provider') || '').trim(), model: String(form.get('model') || '').trim() } }) });
      await refresh();
    } catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)); }
    finally { setBusy(false); }
  }

  async function saveAgent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedAgent || busy) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    try {
      await api(`/api/agents/${encodeURIComponent(selectedAgent.id)}`, { method: 'PATCH', body: JSON.stringify({
        name: form.get('name'), teamId: form.get('teamId'), context: form.get('context'), groupContext: form.get('groupContext'), teamContext: form.get('teamContext'),
      }) });
      await refresh();
    } catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)); }
    finally { setBusy(false); }
  }

  function renderSession(session: Session) {
    const key = sessionKey(session.runtimeId, session.sessionId);
    const historyError = sessionErrors[key];
    const activity = activityPreviews[key];
    const state = sessionState(session, historyError, waitingForAnswer[key]);
    const stateLabel = historyError ? i18n('Failed') : waitingForAnswer[key] ? i18n('Waiting for answer') : session.running ? i18n('Running') : i18n('Completed');
    const title = titleOf(session);
    return <SidebarMenuSubItem key={`${session.runtimeId}:${session.sessionId}`}>
      <SidebarMenuButton
        className="groupspace__session-row"
        value={`session:${session.runtimeId}:${session.sessionId}`}
        tooltip={`${stateLabel}：${title}`}
        isActive={selection?.kind === 'session' && selection.id === session.sessionId && selection.runtimeId === session.runtimeId}
        aria-label={`${stateLabel}：${title}`}
        onClick={() => setSelection({ kind: 'session', id: session.sessionId, runtimeId: session.runtimeId })}
      >
        <span className="groupspace__session-icon" aria-hidden><Symbol name="common:session-bubble" size={16} /></span>
        <span className="groupspace__session-state"><StateDot state={state} size={10} /></span>
        <span className="groupspace__session-copy">
          <span className="groupspace__session-title">{title}</span>
          <SessionActivityRow activity={activity} error={historyError} active={state === 'ongoing'} />
        </span>
      </SidebarMenuButton>
    </SidebarMenuSubItem>;
  }

  function renderTeam(team: Team) {
    const children = teamChildren(team.id);
    const teamAgents = agentsForTeam(team.id);
    const rootSessions = team.id === ROOT_TEAM_ID
      ? sessions.filter((session) => !session.agentId && (!filtered || titleOf(session).toLowerCase().includes(filtered)))
      : [];
    const hasContent = children.length > 0 || teamAgents.length > 0 || rootSessions.length > 0;
    const open = expandedTeams.has(team.id) || Boolean(filtered);
    return (
      <SidebarMenuItem
        key={team.id}
        collapsible={hasContent}
        open={open}
        onOpenChange={(value) => setExpanded(team.id, value)}
      >
        <SidebarMenuButton
          value={`team:${team.id}`}
          isActive={activeTeamId === team.id}
          tooltip={team.name}
          onClick={() => setActiveTeamId(team.id)}
        >
          <span className="groupspace__team-icon" data-kind={team.id === ROOT_TEAM_ID ? 'group' : 'team'} aria-hidden>{team.id === ROOT_TEAM_ID ? <Symbol name="common:grid" size={16} /> : <Symbol name="common:team-people" size={16} />}</span><span>{team.name}</span>
        </SidebarMenuButton>
        {team.id !== ROOT_TEAM_ID ? <SidebarMenuAction
          showOnHover
          title={i18n('Rename team')}
          aria-label={i18n('Rename team')}
          onClick={() => { setEditingTeamId(team.id); setDialogValue(team.name); setDialogKind('rename-team'); }}
        >···</SidebarMenuAction> : null}
        {hasContent ? <SidebarMenuSub>
          {rootSessions.map(renderSession)}
          {teamAgents.map((agent) => {
            const agentSessions = sessionsForAgent(agent.id);
            const agentOpen = expandedTeams.has(`agent:${agent.id}`) || Boolean(filtered);
            return <SidebarMenuItem
              key={agent.id}
              collapsible={agentSessions.length > 0}
              open={agentOpen}
              onOpenChange={(value) => setExpanded(`agent:${agent.id}`, value)}
            >
              <SidebarMenuButton
                value={`agent:${agent.id}`}
                tooltip={agent.name}
                isActive={selection?.kind === 'agent' && selection.id === agent.id}
                onClick={() => { setSelection({ kind: 'agent', id: agent.id }); setTab('model'); }}
              >
                <span className="groupspace__agent-icon" aria-hidden><Symbol name="common:agent-portrait" size={16} /></span><span>{agent.name}</span>
              </SidebarMenuButton>
              <SidebarMenuAction showOnHover title={i18n('Start a session')} aria-label={i18n('Start a session')} onClick={() => startSession(agent)}>＋</SidebarMenuAction>
              {agentSessions.length ? <SidebarMenuSub>{agentSessions.map(renderSession)}</SidebarMenuSub> : null}
            </SidebarMenuItem>;
          })}
          {children.map(renderTeam)}
        </SidebarMenuSub> : null}
      </SidebarMenuItem>
    );
  }

  return (
    <div className="groupspace ea-app" data-ds-dark-theme={dark || undefined}>
      <SidebarProvider
        ref={layoutRef}
        className="groupspace__sidebar-layout"
        open={treeOpen}
        onOpenChange={(open) => {
          if (narrowLayout) setNarrowTreeOpen(open);
          else setCollapsed(!open);
        }}
        shortcut={false}
        breakpoint={0}
        style={{
          '--lg-sidebar-width': `${treeWidth}px`,
          '--lg-sidebar-width-icon': '50px',
        } as CSSProperties}
      >
        <Sidebar collapsible="icon" className="groupspace__sidebar-panel">
          <SidebarHeader className="groupspace__sidebar-header">
            <div className="groupspace__sidebar-title"><strong>{i18n('Team structure')}</strong><SidebarTrigger aria-label={i18n('Toggle team tree')} title={i18n('Toggle team tree')} /></div>
            <div className="groupspace__tree-tools">
              <SearchField value={query} onValueChange={setQuery} placeholder={i18n('Search')} aria-label={i18n('Search teams, agents, sessions')} />
              <Button size="sm" title={i18n('Create team')} aria-label={i18n('Create team')} onClick={() => { setDialogKind('team'); setDialogValue(''); }}>＋</Button>
              <Button size="sm" title={i18n('Create agent')} aria-label={i18n('Create agent')} onClick={() => { setDialogKind('agent'); setDialogValue(''); }}>✳</Button>
            </div>
          </SidebarHeader>
          <SidebarContent className="groupspace__sidebar-content">
            {loading ? <div className="groupspace__tree-loading"><Spinner /></div> : <SidebarGroup>
              <SidebarGroupContent><SidebarMenu>{visibleTeams.filter((team) => !team.parentId).map(renderTeam)}</SidebarMenu></SidebarGroupContent>
            </SidebarGroup>}
          </SidebarContent>
          {treeOpen ? <div className="groupspace__resize" role="separator" aria-orientation="vertical" aria-label={i18n('Resize team tree')} aria-valuemin={160} aria-valuemax={720} aria-valuenow={treeWidth} tabIndex={0} onPointerDown={onResizeStart} onPointerMove={onResizeMove} onPointerUp={onResizeEnd} onPointerCancel={onResizeEnd} onLostPointerCapture={onResizeEnd} onKeyDown={(event) => {
            const delta = event.key === 'ArrowLeft' ? -24 : event.key === 'ArrowRight' ? 24 : 0;
            const max = Math.max(160, Math.min(720, (layoutRef.current?.clientWidth || window.innerWidth) - 200));
            const next = delta ? Math.max(160, Math.min(max, treeWidth + delta)) : event.key === 'Home' ? 160 : event.key === 'End' ? max : null;
            if (next !== null) {
              event.preventDefault();
              setTreeWidth(next);
              try { localStorage.setItem(TREE_WIDTH_KEY, String(next)); } catch { /* Storage can be unavailable. */ }
              saveTreePreferences({ sidebarWidth: next });
            }
          }} /> : null}
        </Sidebar>
        <SidebarInset className="groupspace__workspace" aria-label={i18n('Conversation')}>
        {selectedAgent ? <>
          <header className="groupspace__pane-header"><h1>{selectedAgent.name}</h1><nav aria-label={i18n('Agent settings')}>
            {(['model', 'host', 'permissions'] as const).map((item) => <button type="button" key={item} className={tab === item ? 'is-active' : ''} onClick={() => { setTab(item); }}>{i18n(item === 'permissions' ? 'Tool permissions' : item === 'host' ? 'Host' : 'Model')}</button>)}
          </nav><Button destructive disabled={busy} onClick={() => { setDeleteTarget(selection); setDialogKind('delete'); }}>{i18n('Delete')}</Button><Button variant="filled" disabled={busy} onClick={() => startSession(selectedAgent)}>{i18n('New session')}</Button></header>
          {tab === 'host' ? <form className="groupspace__agent-form" key={`${selectedAgent.id}:${selectedAgent.updatedAt}`} onSubmit={(event) => void saveAgent(event)}>
            <h2>{i18n('Agent settings')}</h2>
            <label><span>{i18n('Name')}</span><Input name="name" defaultValue={selectedAgent.name} required maxLength={100} /></label>
            <label><span>{i18n('Team')}</span><select name="teamId" defaultValue={selectedAgent.teamId || ROOT_TEAM_ID}>{teams.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}</select></label>
            <label><span>{i18n('Group context')}</span><textarea name="groupContext" defaultValue={selectedAgent.groupContext || ''} rows={4} /></label>
            <label><span>{i18n('Team context')}</span><textarea name="teamContext" defaultValue={selectedAgent.teamContext || ''} rows={4} /></label>
            <label><span>{i18n('Agent context')}</span><textarea name="context" defaultValue={selectedAgent.context || ''} rows={5} /></label>
            <Button type="submit" variant="filled" disabled={busy}>{busy ? i18n('Saving…') : i18n('Save')}</Button>
          </form> : tab === 'permissions' ? <div className="groupspace__settings-empty"><h2>{i18n('Tool permissions')}</h2><p>{i18n('Tool permission controls are not available for this Harness.')}</p></div> : <form className="groupspace__agent-form groupspace__agent-model" onSubmit={(event) => void saveAgentModel(event)}><h2>{i18n('Model')}</h2><p className="groupspace__model-note">{i18n('Choose the provider and model used by this Agent.')}</p><label><span>{i18n('Provider')}</span><Input name="provider" defaultValue={selectedAgent.model?.provider || runtimes[0]?.provider || ''} required /></label><label><span>{i18n('Model')}</span><Input name="model" defaultValue={selectedAgent.model?.model || runtimes[0]?.model || ''} required /></label><Button type="submit" variant="filled" disabled={busy}>{busy ? i18n('Saving…') : i18n('Save model')}</Button></form>}
        </> : selectedSession ? <>
          <ConversationRoot
            key={`${selectedSession.runtimeId}:${selectedSession.sessionId}`}
            blank={false}
            title={titleOf(selectedSession)}
            renaming={false}
            titleEditor={null}
            actions={selectedSession.running ? <Button disabled={busy} onClick={() => void cancelSession()}>{i18n('Stop')}</Button> : null}
            view={conversationView}
            onViewChange={setConversationView}
            chat={historyLoading ? <div className="groupspace__history-loading" role="status"><Spinner /><span>{i18n('Loading...')}</span></div> : <ChatView messages={messages} addons={[]} running={Boolean(selectedSession.running)} runningTurnStartTime={null} historyHasMore={false} loadingOlder={false} loadedMessages={messages.length} totalMessages={messages.length} historyPageSize={500} onLoadOlder={() => {}} onOpenDetails={setSelectedTool} />}
            trajectory={historyLoading ? <div className="groupspace__history-loading" role="status"><Spinner /><span>{i18n('Loading...')}</span></div> : <TrajectoryView messages={messages} history={historyEntries} session={{ sessionId: selectedSession.sessionId, updatedAt: selectedSession.updatedAt || selectedSession.createdAt || 0, running: Boolean(selectedSession.running), blank: Boolean(selectedSession.blank) }} />}
            composerBackground="transparent"
            composer={<form className="groupspace__composer" onSubmit={(event) => void sendMessage(event)}>
              <Input style={composerGlassStyle} aria-label={i18n('Message')} value={composer} onValueChange={setComposer} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} />
              {selectedSession.running ? (
                <Button type="button" icon={<Symbol name="history:stop-fill-16" size={16} />} aria-label={i18n('Stop')} title={i18n('Stop')} tint="#ff6166" disabled={busy} loading={busy} onClick={() => void cancelSession()} />
              ) : (
                <Button type="submit" icon={<Symbol name="history:send-outline-16" size={18} />} aria-label={i18n('Send')} title={i18n('Send')} variant="filled" disabled={busy || !composer.trim()} loading={busy} />
              )}
            </form>}
          />
          {selectedTool ? <DetailsPanel title={titleOf(selectedSession)} running={Boolean(selectedSession.running)} models={null} tool={selectedTool} onClose={() => setSelectedTool(null)} /> : null}
          {error ? <p className="groupspace__error" role="alert">{error}</p> : null}
        </> : selection?.kind === 'draft' ? <>
          <header className="groupspace__pane-header groupspace__conversation-header"><div><h1>{i18n('New session')}</h1><span>{agents.find((agent) => agent.id === selection.id)?.name || i18n('Agent')}</span></div></header>
          <div className="groupspace__conversation-empty">{i18n('Your first message will start this session.')}</div>
          {error ? <p className="groupspace__error" role="alert">{error}</p> : null}
          <form className="groupspace__composer" onSubmit={(event) => void sendMessage(event)}>
            <Input style={composerGlassStyle} aria-label={i18n('Message')} autoFocus value={composer} onValueChange={setComposer} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} />
            <Button type="submit" icon={<Symbol name="history:send-outline-16" size={18} />} aria-label={i18n('Send')} title={i18n('Send')} variant="filled" disabled={busy || !composer.trim()} loading={busy} />
          </form>
        </> : !selectedAgent && !selectedSession && selection?.kind !== 'draft' && activeTeamId !== ROOT_TEAM_ID ? <>
          <header className="groupspace__pane-header groupspace__conversation-header"><div><h1>{teams.find((team) => team.id === activeTeamId)?.name || i18n('Team structure')}</h1><span>{i18n('Select an Agent or session to continue')}</span></div><Button destructive disabled={busy} onClick={() => { setDeleteTarget({ kind: 'team', id: activeTeamId }); setDialogKind('delete'); }}>{i18n('Delete team')}</Button><Button onClick={() => void refresh()} disabled={loading}>{i18n('Refresh')}</Button></header>
          <div className="groupspace__conversation-empty">{i18n('Choose an Agent to view its settings, or start a session from the tree.')}</div>
        </> : <div className="groupspace__conversation-empty">{i18n('Select a session or start a new one.')}</div>}
        {error && !selectedSession ? <p className="groupspace__error" role="alert">{error}</p> : null}
        </SidebarInset>
      <Dialog
        open={dialogKind !== null}
        onOpenChange={(open) => { if (!open && !busy) { setDialogKind(null); setDeleteTarget(null); } }}
        title={i18n(dialogKind === 'delete' ? 'Delete selected item?' : dialogKind === 'team' ? 'Create team' : dialogKind === 'rename-team' ? 'Rename team' : 'New agent')}
        description={i18n(dialogKind === 'delete' ? 'This action cannot be undone.' : dialogKind === 'team' ? 'Add a team under the selected team.' : dialogKind === 'rename-team' ? 'Choose a new name for this team.' : 'Create an Agent in the selected team.')}
        actions={<><Button disabled={busy} onClick={() => { setDialogKind(null); setDeleteTarget(null); }}>{i18n('Cancel')}</Button><Button variant="filled" destructive={dialogKind === 'delete'} disabled={busy || (dialogKind !== 'delete' && !dialogValue.trim())} onClick={() => { if (dialogKind === 'team') void createTeam(); else if (dialogKind === 'rename-team') void renameTeam(); else if (dialogKind === 'agent') void createAgent(); else if (dialogKind === 'delete') void deleteSelected(); }}>{busy ? i18n(dialogKind === 'delete' ? 'Deleting…' : 'Saving…') : i18n(dialogKind === 'rename-team' ? 'Save' : dialogKind === 'delete' ? 'Delete' : 'Create')}</Button></>}
      >
        {dialogKind !== 'delete' ? <label className="groupspace__dialog-field"><span>{i18n(dialogKind === 'team' || dialogKind === 'rename-team' ? 'Team name' : 'Agent name')}</span><Input autoFocus value={dialogValue} onValueChange={setDialogValue} onKeyDown={(event) => { if (event.key === 'Enter' && dialogValue.trim() && !busy) { event.preventDefault(); if (dialogKind === 'team') void createTeam(); else if (dialogKind === 'rename-team') void renameTeam(); else if (dialogKind === 'agent') void createAgent(); } }} /></label> : null}
      </Dialog>
      </SidebarProvider>
    </div>
  );
}
