import { i18n } from '@/i18n';
import type { ChatMessage } from '../types';
import { asObject, assistantStreamKey, eventMessage, type HistoryEntry, type SessionEvent } from './conversation';
import { toolRowModel } from '../tool/tool-call-model';

export type SessionActivityKind = 'agent' | 'user' | 'inject' | 'think' | 'tool' | 'error';
export type SessionSendStatus = 'sending' | 'sent' | 'failed';

export interface SessionActivityPreview {
    seq: number;
    index: number;
    key: string;
    text: string;
    content?: string;
    kind: SessionActivityKind;
    sendStatus?: SessionSendStatus;
}

function firstLine(value: string): string {
    return value.split('\n', 1)[0] ?? value;
}

function latestLine(value: string): string {
    const visible = value.trimEnd();
    const newline = visible.lastIndexOf('\n');
    return newline < 0 ? visible : visible.slice(newline + 1);
}

function flatLine(value: string): string {
    return value.replace(/\s*\n\s*/g, ' ').replace(/\s+/g, ' ').trim();
}

function assistantText(message: ChatMessage): string {
    return message.eventType === 'assistant/message'
        ? message.segments?.filter((segment) => segment.kind === 'text').map((segment) => segment.text).join('') || message.text
        : message.text;
}

function assistantStage(message: ChatMessage): { label: string; kind: SessionActivityKind } {
    return message.eventType === 'assistant/chunk' && message.segments?.at(-1)?.kind === 'reasoning'
        ? { label: i18n('Thinking'), kind: 'think' }
        : { label: i18n('Agent'), kind: 'agent' };
}

function previewForMessage(message: ChatMessage, seq: number, index: number, key: string, userName: string): SessionActivityPreview {
    if (message.role === 'context') return { seq, index, key, kind: 'inject', text: `${i18n('Context injection')} · ${flatLine(message.text)}` };
    if (message.role === 'addon' && message.addonMount) return { seq, index, key, kind: 'inject', text: `${i18n('Plugin mounted')} · ${message.addonMount.addonId}` };
    if (message.role === 'user') return { seq, index, key, kind: 'user', text: `${userName} · ${flatLine(message.text)}`, content: message.text, sendStatus: 'sent' };
    if (message.role === 'assistant') {
        const stage = assistantStage(message);
        const content = assistantText(message);
        return { seq, index, key, kind: stage.kind, text: `${stage.label} · ${latestLine(content)}`, content };
    }
    if (message.role === 'retry') return { seq, index, key, kind: 'think', text: `${i18n('Thinking')} · ${flatLine(message.text)}` };
    if (message.role === 'compaction') return { seq, index, key, kind: 'inject', text: `${i18n('Context compacted')} · ${flatLine(message.compactionSummary || i18n('Updated'))}` };
    if (message.role === 'system') {
        const error = message.eventType === 'turn/error';
        return { seq, index, key, kind: error ? 'error' : 'agent', text: `${i18n(error ? 'Error' : 'Agent')} · ${flatLine(message.text)}` };
    }
    const model = toolRowModel(message);
    if (model.errorSummary) return { seq, index, key, kind: 'error', text: `${i18n('Tool')} · ${model.errorSummary}` };
    if (message.eventType === 'tool/result' && model.output) return { seq, index, key, kind: 'tool', text: `${i18n('Tool')} · ${firstLine(model.output)}` };
    return { seq, index, key, kind: 'tool', text: `${i18n('Tool')} · ${model.title} · ${model.summary}` };
}

function activityKey(event: SessionEvent, message: ChatMessage): string {
    if (message.role === 'context') return `${message.key}-${event.seq}`;
    if (message.role !== 'assistant') return message.key;
    if (event.type !== 'assistant/chunk') {
        const textIndex = message.segments?.findIndex((segment) => segment.kind === 'text') ?? 0;
        return `${assistantStreamKey(event)}-agent-${Math.max(0, textIndex)}`;
    }
    const chunk = asObject(asObject(event.data).chunk);
    const type = String(chunk.type ?? '');
    const lane = type.includes('reason') ? 'think' : type.includes('text') ? 'agent' : type;
    return `${assistantStreamKey(event)}-${lane}-${String(chunk.index ?? '0')}`;
}

export function activityFromEvent(previous: SessionActivityPreview | undefined, event: SessionEvent, userName = i18n('User')): SessionActivityPreview | null {
    if (event.type === 'turn/start') {
        const turn = String(asObject(event.data).turn ?? event.seq);
        const key = `turn-${turn}`;
        return { seq: event.seq, index: previous?.key === key ? previous.index : (previous?.index ?? 0) + 1, key, kind: 'think', text: `${i18n('Thinking')} · ${i18n('Thinking...')}` };
    }

    const message = eventMessage(event);
    if (!message?.text) return null;
    const key = activityKey(event, message);
    if (message.role === 'user') {
        const confirmedPendingUser = previous?.sendStatus !== undefined && previous.content === message.text;
        return previewForMessage(message, event.seq, confirmedPendingUser ? previous.index : (previous?.index ?? 0) + 1, confirmedPendingUser ? previous.key : key, userName);
    }
    if (event.type === 'assistant/chunk' && previous?.key === key) {
        const content = (previous.content ?? '') + assistantText(message);
        const stage = assistantStage(message);
        return { seq: event.seq, index: previous.index, key, kind: stage.kind, content, text: `${stage.label} · ${latestLine(content)}` };
    }
    return previewForMessage(message, event.seq, (previous?.index ?? 0) + 1, key, userName);
}

export function latestActivityPreview(entries: readonly HistoryEntry[], userName = i18n('User')): SessionActivityPreview | null {
    let latest: SessionActivityPreview | undefined;
    for (const entry of [...entries].sort((left, right) => left.event.seq - right.event.seq)) {
        const next = activityFromEvent(latest, entry.event, userName);
        if (next) latest = next;
    }
    return latest ?? null;
}

export function mergeActivityPreview(previous: SessionActivityPreview | undefined, next: SessionActivityPreview): SessionActivityPreview {
    return previous && previous.seq > next.seq && previous.key !== next.key ? previous : next;
}

export function userActivityPreview(previous: SessionActivityPreview | undefined, key: string, text: string, sendStatus: SessionSendStatus, userName = i18n('User')): SessionActivityPreview {
    const same = previous?.key === key ? previous : undefined;
    return {
        seq: same ? same.seq : (previous?.seq ?? 0) + 0.5,
        index: same ? same.index : (previous?.index ?? 0) + 1,
        key,
        kind: 'user',
        text: `${userName} · ${flatLine(text)}`,
        content: text,
        sendStatus,
    };
}
