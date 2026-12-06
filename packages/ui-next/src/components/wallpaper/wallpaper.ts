import { useSyncExternalStore } from 'react';
import { injectedValue, putSetting } from '../../desktop/persist';

const PREFS_KEY = 'ejunz.desktop';
const PICSUM = 'https://picsum.photos';
export const DIM_MAX = 0.7;
export const DIM_DEFAULT = 0.25;

export interface Photo {
  id: string;
  author: string;
  src: string;
  w: number;
  h: number;
}

export interface Preset {
  id: string;
  name: string;
  css: string;
}

export type Wallpaper =
  | { kind: 'random' }
  | { kind: 'default' }
  | { kind: 'preset'; id: string }
  | { kind: 'photo'; photo: Photo };

export interface Prefs {
  wallpaper: Wallpaper;
  dim: number;
  blur: boolean;
  last: string | null;
}

export const PRESETS: Preset[] = [
  { id: 'graphite', name: 'Graphite', css: 'linear-gradient(165deg, #2a2a2a 0%, #131313 45%, #050505 100%)' },
  { id: 'midnight', name: 'Midnight', css: 'radial-gradient(120% 90% at 15% 0%, #1d2c52 0%, #0a1328 45%, #03050b 100%)' },
  { id: 'aurora', name: 'Aurora', css: 'radial-gradient(80% 60% at 82% 8%, rgb(30 170 135 / 50%), transparent 70%), radial-gradient(90% 70% at 8% 35%, rgb(80 64 190 / 50%), transparent 70%), linear-gradient(#06080f, #020305)' },
  { id: 'dusk', name: 'Dusk', css: 'linear-gradient(160deg, #432150 0%, #1e1336 42%, #0a0912 100%)' },
  { id: 'ember', name: 'Ember', css: 'radial-gradient(120% 85% at 85% 110%, #74300f 0%, #261108 50%, #070404 100%)' },
  { id: 'forest', name: 'Forest', css: 'linear-gradient(170deg, #1a382f 0%, #0c1c17 50%, #040807 100%)' },
  { id: 'black', name: 'Black', css: '#000' },
];

export const PHOTOS: Photo[] = [
  { id: '1022', author: 'Vashishtha Jogi', w: 5000, h: 2813, src: 'bClr95glx6k' },
  { id: '1042', author: 'Jeremy Thomas', w: 3333, h: 5000, src: 'rMmibFe4czY' },
  { id: '1019', author: 'Patrick Fore', w: 5000, h: 3333, src: 'V6s1cmE39XM' },
  { id: '1015', author: 'Alexey Topolyanskiy', w: 5000, h: 3333, src: '-oWyJoSqBRM' },
  { id: '1018', author: 'Andrew Ridley', w: 3914, h: 2935, src: 'Kt5hRENuotI' },
  { id: '1016', author: 'Philippe Wuyts', w: 3844, h: 2563, src: '_h7aBovKia4' },
  { id: '1036', author: 'Wolfgang Lutz', w: 4608, h: 3072, src: 'yOujaSETXlo' },
  { id: '1043', author: 'Christian Joudrey', w: 5000, h: 3333, src: 'mWRR1xj95hg' },
  { id: '1041', author: 'Tim Marshall', w: 5000, h: 2813, src: 'yEOCA6oiVqg' },
  { id: '1051', author: 'Ales Krivec', w: 4928, h: 3264, src: 'HkTMcmlMOUQ' },
  { id: '1039', author: 'Andrew Coelho', w: 5000, h: 3337, src: 'VB-w_3dnyvI' },
  { id: '1050', author: 'Joseph Barrientos', w: 5000, h: 3333, src: 'xcC5ozHk_N8' },
];

const DEFAULT_PREFS: Prefs = { wallpaper: { kind: 'random' }, dim: DIM_DEFAULT, blur: false, last: null };

export function wallpaperKey(wallpaper: Wallpaper): string {
  if (wallpaper.kind === 'random' || wallpaper.kind === 'default') return wallpaper.kind;
  if (wallpaper.kind === 'preset') return `preset:${wallpaper.id}`;
  return `photo:${wallpaper.photo.id}`;
}

export function thumbUrl(id: string): string {
  return `${PICSUM}/id/${encodeURIComponent(id)}/240/150.webp`;
}

export function photoLink(photo: Photo): string {
  return `https://unsplash.com/photos/${encodeURIComponent(photo.src)}`;
}

function clamp(value: number, lo: number, hi: number) {
  return Math.min(hi, Math.max(lo, value));
}

function parsePhoto(value: unknown): Photo | null {
  const photo = value as Partial<Photo> | null;
  if (!photo || typeof photo.id !== 'string' || !/^\d+$/.test(photo.id)) return null;
  if (typeof photo.author !== 'string' || typeof photo.src !== 'string') return null;
  return {
    id: photo.id,
    author: photo.author,
    src: photo.src,
    w: typeof photo.w === 'number' && photo.w > 0 ? photo.w : 5000,
    h: typeof photo.h === 'number' && photo.h > 0 ? photo.h : 3333,
  };
}

function parsePrefs(raw: string | null): Prefs {
  try {
    const value = JSON.parse(raw ?? '{}') as Partial<Prefs> & { wallpaper?: { kind?: string; id?: string; photo?: unknown } };
    const wallpaper = value.wallpaper;
    let next: Wallpaper = { kind: 'random' };
    if (wallpaper?.kind === 'default') next = { kind: 'default' };
    else if (wallpaper?.kind === 'preset' && PRESETS.some((preset) => preset.id === wallpaper.id)) next = { kind: 'preset', id: wallpaper.id as string };
    else if (wallpaper?.kind === 'photo') {
      const photo = parsePhoto(wallpaper.photo);
      if (photo) next = { kind: 'photo', photo };
    }
    return {
      wallpaper: next,
      dim: typeof value.dim === 'number' ? clamp(value.dim, 0, DIM_MAX) : DIM_DEFAULT,
      blur: value.blur === true,
      last: typeof value.last === 'string' && /^\d+$/.test(value.last) ? value.last : null,
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

interface DesktopState {
  prefs: Prefs;
  draft: Prefs | null;
  draftPreviewUrl: string | null;
  draftPreviewPhoto: Photo | null;
  shownUrl: string | null;
  shownPhoto: Photo | null;
  pending: string | null;
  error: string | null;
  persistError: string | null;
  more: Photo[];
  moreBusy: boolean;
}

function prefsFrom(value: unknown): Prefs | null {
  if (!value || typeof value !== 'object') return null;
  return parsePrefs(JSON.stringify(value));
}

function bootPrefs(): Prefs {
  const stored = prefsFrom(injectedValue('desktopPrefs'));
  if (stored) return stored;
  if (typeof localStorage === 'undefined') return { ...DEFAULT_PREFS };
  const raw = localStorage.getItem(PREFS_KEY);
  const prefs = parsePrefs(raw);
  if (raw) void putSetting('desktop.prefs', prefs).catch(() => {});
  return prefs;
}

const listeners = new Set<() => void>();
let state: DesktopState = {
  prefs: bootPrefs(),
  draft: null,
  draftPreviewUrl: null,
  draftPreviewPhoto: null,
  shownUrl: null,
  shownPhoto: null,
  pending: null,
  error: null,
  persistError: null,
  more: [],
  moreBusy: false,
};
let previewSeq = 0;
let queuedPrefs: Prefs | null = null;
let saveTimer = 0;
let loadSeq = 0;
let started = false;

function emit() {
  listeners.forEach((listener) => listener());
}

function setState(patch: Partial<DesktopState>) {
  state = { ...state, ...patch };
  emit();
}

function flushPrefs() {
  const prefs = queuedPrefs;
  queuedPrefs = null;
  if (!prefs) return;
  void putSetting('desktop.prefs', prefs).then(() => {
    if (state.persistError) setState({ persistError: null });
  }).catch((error: unknown) => {
    setState({ persistError: error instanceof Error ? error.message : String(error) });
  });
}

function savePrefs(prefs: Prefs) {
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* this load only */ }
  queuedPrefs = prefs;
  if (typeof window === 'undefined') return;
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(flushPrefs, 400);
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => {
    if (!queuedPrefs) return;
    const body = JSON.stringify({ key: 'desktop.prefs', value: queuedPrefs });
    queuedPrefs = null;
    window.clearTimeout(saveTimer);
    void fetch('/api/desktop/settings', {
      method: 'POST',
      credentials: 'same-origin',
      keepalive: true,
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body,
    });
  });
}

function commit(patch: Partial<Prefs>) {
  const prefs = { ...state.prefs, ...patch };
  setState({ prefs });
  savePrefs(prefs);
}

function editing(): Prefs {
  return state.draft ?? state.prefs;
}

function samePrefs(left: Prefs, right: Prefs) {
  return wallpaperKey(left.wallpaper) === wallpaperKey(right.wallpaper) && left.dim === right.dim && left.blur === right.blur && left.last === right.last;
}

function editDraft(patch: Partial<Prefs>) {
  const next = { ...editing(), ...patch };
  setState({ draft: samePrefs(next, state.prefs) ? null : next });
}

function pickRandom(not: Array<string | null | undefined>): Photo {
  const pool = [...PHOTOS, ...state.more];
  const left = pool.filter((photo) => !not.includes(photo.id));
  const from = left.length ? left : pool;
  return from[Math.min(from.length - 1, Math.floor(Math.random() * from.length))]!;
}

async function showPhoto(photo: Photo, seq: number) {
  const width = 1600;
  const height = Math.max(900, Math.round(1600 * photo.h / photo.w));
  const response = await fetch(`${PICSUM}/id/${encodeURIComponent(photo.id)}/${width}/${height}.webp`, { referrerPolicy: 'no-referrer' });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  if (seq !== loadSeq) return;
  setState({ shownUrl: response.url, shownPhoto: photo, pending: null, error: null });
}

async function roll(quiet = false) {
  const seq = ++loadSeq;
  const photo = pickRandom([state.prefs.last, state.shownPhoto?.id]);
  setState({ pending: 'random', error: null });
  try {
    await showPhoto(photo, seq);
    if (seq !== loadSeq) return;
    commit({ last: photo.id });
  } catch (error) {
    if (seq !== loadSeq) return;
    setState({ pending: null, error: quiet ? state.error : (error instanceof Error ? error.message : String(error)) });
  }
}

export function useDesktop<T>(pick: (value: DesktopState) => T): T {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, () => pick(state));
}

export function ensureDesktop() {
  if (started || typeof window === 'undefined') return;
  started = true;
  const wallpaper = state.prefs.wallpaper;
  if (wallpaper.kind === 'random') void roll(true);
  else if (wallpaper.kind === 'photo') {
    const seq = ++loadSeq;
    setState({ pending: wallpaperKey(wallpaper) });
    void showPhoto(wallpaper.photo, seq).catch((error) => {
      if (seq !== loadSeq) return;
      setState({ pending: null, error: error instanceof Error ? error.message : String(error) });
    });
  }
}

export function setWallpaper(wallpaper: Wallpaper) {
  editDraft({ wallpaper });
  setState({ error: null });
}

export function setDim(dim: number) {
  editDraft({ dim: clamp(dim, 0, DIM_MAX) });
}

export function setBlur(blur: boolean) {
  editDraft({ blur });
}

export async function nextRandom() {
  const photo = pickRandom([editing().last, state.draftPreviewPhoto?.id]);
  const seq = ++previewSeq;
  try {
    const width = 1600;
    const height = Math.max(900, Math.round(1600 * photo.h / photo.w));
    const response = await fetch(`${PICSUM}/id/${encodeURIComponent(photo.id)}/${width}/${height}.webp`, { referrerPolicy: 'no-referrer' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    if (seq !== previewSeq) return;
    editDraft({ last: photo.id });
    setState({ draftPreviewUrl: response.url, draftPreviewPhoto: photo, error: null });
  } catch (error) {
    if (seq !== previewSeq) return;
    setState({ error: error instanceof Error ? error.message : String(error) });
  }
}

export function keepRandom() {
  const photo = state.draftPreviewPhoto ?? (state.prefs.wallpaper.kind === 'random' ? state.shownPhoto : null);
  if (!photo) return;
  editDraft({ wallpaper: { kind: 'photo', photo }, last: photo.id });
}

export function useDesktopChanged(): boolean {
  return useDesktop((value) => value.draft !== null);
}

async function showSaved(prefs: Prefs, preview: Photo | null) {
  const wallpaper = prefs.wallpaper;
  if (wallpaper.kind === 'default' || wallpaper.kind === 'preset') {
    loadSeq += 1;
    setState({ shownUrl: null, shownPhoto: null, pending: null });
    return;
  }
  if (wallpaper.kind === 'photo') {
    const seq = ++loadSeq;
    setState({ pending: wallpaperKey(wallpaper) });
    await showPhoto(wallpaper.photo, seq);
    return;
  }
  if (preview) {
    const seq = ++loadSeq;
    setState({ pending: 'random' });
    await showPhoto(preview, seq);
    return;
  }
  await roll(true);
}

export async function saveDesktop() {
  const next = state.draft;
  const preview = state.draftPreviewPhoto;
  if (!next) return;
  setState({ prefs: next, draft: null, draftPreviewUrl: null, draftPreviewPhoto: null, persistError: null });
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(next)); } catch { /* this load only */ }
  queuedPrefs = null;
  if (typeof window !== 'undefined') window.clearTimeout(saveTimer);
  await putSetting('desktop.prefs', next);
  await showSaved(next, preview);
}

export async function morePhotos() {
  if (state.moreBusy) return;
  setState({ moreBusy: true });
  try {
    const page = 2 + Math.floor(state.more.length / 20);
    const response = await fetch(`${PICSUM}/v2/list?page=${page}&limit=30`, { referrerPolicy: 'no-referrer' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const list = await response.json() as Array<{ id?: string; author?: string; width?: number; height?: number; url?: string }>;
    const extra = list.flatMap((entry) => {
      const src = typeof entry.url === 'string' ? entry.url.split('/').filter(Boolean).pop() : undefined;
      const photo = parsePhoto({ id: entry.id, author: entry.author, src, w: entry.width, h: entry.height });
      return photo && photo.w >= photo.h ? [photo] : [];
    });
    const known = new Set([...PHOTOS, ...state.more].map((photo) => photo.id));
    setState({ more: [...state.more, ...extra.filter((photo) => !known.has(photo.id))], moreBusy: false });
  } catch (error) {
    setState({ moreBusy: false, error: error instanceof Error ? error.message : String(error) });
  }
}
