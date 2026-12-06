/* SPDX-License-Identifier: MIT */
/* Copyright (C) 2026 Pooya Parsa <pooya@pi0.io> */
/* Keyboard diagram and keycap UI copied from unkernel/web/src/components/KeysHud.tsx. */
import type { CSSProperties, ReactNode } from 'react';
import { i18n } from '../../service/i18n';
import './keyboard-help.css';

interface PKey { k?: string; s?: string; w?: number; label?: string }
type Group = 'app' | 'container';
interface Binding {
    key: string;
    displayKey?: string;
    group: Group;
    label: string;
    brief: string;
    alias?: boolean;
    width?: number;
}

const chars = (keys: string, shifted?: string): PKey[] => [...keys].map((k, i) => ({ k, s: shifted ? shifted[i] : k.toUpperCase() }));
const mod = (label: string, w: number): PKey => ({ label, w });
const ROWS: PKey[][] = [
    [...chars('`1234567890-=', '~!@#$%^&*()_+'), { k: 'Backspace', label: 'delete', w: 2 }],
    [{ k: 'Tab', label: 'tab', w: 1.5 }, ...chars('qwertyuiop'), ...chars('[]', '{}'), { k: '\\', s: '|', w: 1.5 }],
    [mod('caps', 1.75), ...chars('asdfghjkl'), ...chars(';\'', ':"'), { k: 'Enter', label: 'return', w: 2.25 }],
    [mod('shift', 2.25), ...chars('zxcvbnm'), ...chars(',./', '<>?'), mod('shift', 2.75)],
];
const ARROWS: Array<[string, number, number]> = [['↑', 2, 1], ['←', 1, 2], ['↓', 2, 2], ['→', 3, 2]];
const APPLE_MODIFIERS = [mod('control', 1.5), mod('option', 1.25), mod('⌘', 1.5), { k: ' ', label: '', w: 6.5 }, mod('⌘', 1.5), mod('option', 1.25), mod('control', 1.5)];
const PC_MODIFIERS = [mod('ctrl', 1.5), mod('super', 1.25), mod('alt', 1.5), { k: ' ', label: '', w: 6.5 }, mod('alt', 1.5), mod('super', 1.25), mod('ctrl', 1.5)];

const BINDINGS: Binding[] = [
    { key: '↑', group: 'container', label: 'Previous or next Settings section', brief: 'section' },
    { key: '↓', group: 'container', label: 'Previous or next Settings section', brief: 'section' },
    { key: '←', group: 'app', label: 'Previous or next Settings section; move through Apps', brief: 'navigate' },
    { key: '→', group: 'app', label: 'Previous or next Settings section; move through Apps', brief: 'navigate' },
    { key: 'Tab', group: 'app', label: 'Move focus; Shift-Tab moves focus back', brief: 'focus' },
    { key: 'Enter', group: 'app', label: 'Open the selected app', brief: 'open' },
    { key: 'Escape', displayKey: 'Esc', width: 1.25, group: 'app', label: 'Close the Apps launcher or an open menu', brief: 'close' },
    { key: 'Home', width: 1.7, group: 'container', label: 'First Settings section', brief: 'first' },
    { key: 'End', width: 1.7, group: 'container', label: 'Last Settings section', brief: 'last' },
];

function isApplePlatform() {
    if (typeof navigator === 'undefined') return false;
    const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
    return /mac|iphone|ipad|ipod|ios/i.test(nav.userAgentData?.platform || nav.platform || nav.userAgent);
}

function Hit({ binding, className, children }: { binding: Binding; className: string; children: ReactNode }) {
    return <span className={className} title={i18n(binding.label)}>{children}</span>;
}

function Cap({ pk, main, shifted, style }: { pk: PKey; main?: Binding; shifted?: Binding; style?: CSSProperties }) {
    const binding = main ?? shifted;
    const legend = pk.label ? i18n(pk.label) : pk.label ?? (binding === shifted && shifted ? pk.s : pk.k) ?? '';
    const css = { '--w': pk.w ?? 1, ...style } as CSSProperties;
    if (!binding) return <div className="kc" style={css}><span className="kc-leg">{legend}</span></div>;
    return (
        <div className="kc" data-lit={binding.alias ? 'faint' : 'on'} data-group={binding.group} style={css}>
            <Hit binding={binding} className="kc-hit">
                <span className="kc-leg">{legend}</span>
                <span className="kc-word">{i18n(binding.brief)}</span>
            </Hit>
            {main && shifted ? <span className="kc-shift">{shifted.displayKey ?? shifted.key}</span> : null}
        </div>
    );
}

function Keyboard() {
    const apple = isApplePlatform();
    const bindings = BINDINGS;
    const byKey = new Map(bindings.map((binding) => [binding.key, binding]));
    const drawn = new Set<string>();
    const take = (key?: string) => {
        const binding = key === undefined ? undefined : byKey.get(key);
        if (binding) drawn.add(binding.key);
        return binding;
    };
    const rows = [...ROWS, apple ? APPLE_MODIFIERS : PC_MODIFIERS].map((row, rowIndex) => (
        <div key={rowIndex} className="kbd-row">
            {row.map((pk, keyIndex) => <Cap key={`${rowIndex}-${keyIndex}`} pk={pk} main={take(pk.k)} shifted={take(pk.s)} />)}
        </div>
    ));
    const arrows = ARROWS.map(([key, column, row]) => (
        <Cap key={key} pk={{ k: key }} main={take(key)} style={{ gridColumn: column, gridRow: row }} />
    ));
    const other = bindings.filter((binding) => !drawn.has(binding.key));
    return (
        <div className="kbd">
            <div className="kbd-board">
                <div className="kbd-rows">{rows}</div>
                <div className="kbd-arrows">{arrows}</div>
            </div>
            {other.length ? (
                <div className="kbd-other">
                    <span className="kbd-other-label">{i18n('other')}</span>
                    {other.map((binding) => <Cap key={binding.key} pk={{ k: binding.key, label: binding.displayKey, w: binding.width }} main={binding} />)}
                </div>
            ) : null}
        </div>
    );
}

function Key({ children }: { children: string }) {
    return <kbd>{children}</kbd>;
}

const HELP_ROWS: Array<[string[], string, string]> = [
    [['↑', '↓', '←', '→'], 'Settings', 'Previous or next section'],
    [['Home', 'End'], 'Settings', 'First or last section'],
    [['←', '→'], 'Apps', 'Move the selection'],
    [['Enter'], 'Apps', 'Open the selected app'],
    [['Esc'], 'Apps and menus', 'Close the launcher or menu'],
    [['Tab', '⇧Tab'], 'Controls', 'Move focus forward or back'],
];

export function KeyboardHelp() {
    return (
        <div className="keyboard-help">
            <h3 className="keyboard-help-heading is-first">{i18n('Keyboard controls')}<span /></h3>
            <div className="keyboard-help-visual"><Keyboard /></div>
            <h3 className="keyboard-help-heading">{i18n('In Settings and Apps')}<span /></h3>
            <dl className="keyboard-help-table">
                {HELP_ROWS.map(([keys, context, action]) => (
                    <div className="keyboard-help-row" key={keys.join('-')}>
                        <dt>{keys.map((key) => <Key key={key}>{key}</Key>)}</dt>
                        <dd className="keyboard-help-context">{i18n(context)}</dd>
                        <dd>{i18n(action)}</dd>
                    </div>
                ))}
            </dl>
        </div>
    );
}
