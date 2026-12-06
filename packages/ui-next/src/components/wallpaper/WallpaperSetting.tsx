import { useEffect, type ReactNode } from 'react';
import { i18n } from '../../service/i18n';
import {
  DIM_MAX, PHOTOS, PRESETS, ensureDesktop, keepRandom, morePhotos, nextRandom, photoLink,
  setBlur, setDim, setWallpaper, thumbUrl, useDesktop, wallpaperKey, type Photo, type Wallpaper,
} from './wallpaper';
import './wallpaper-setting.css';

function H3({ children }: { children: ReactNode }) {
  return <h3 className="wallpaper-setting__h3">{children}</h3>;
}

function Check({ checked, onChange, children }: { checked: boolean; onChange: (value: boolean) => void; children: ReactNode }) {
  return (
    <label className="wallpaper-setting__check">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.currentTarget.checked)} />
      <span className="wallpaper-setting__box" aria-hidden>[<b>{checked ? 'x' : ' '}</b>]</span>
      <span className={checked ? 'is-on' : ''}>{children}</span>
    </label>
  );
}

function Tile({ label, wallpaper, children }: { label: string; wallpaper: Wallpaper; children: ReactNode }) {
  const key = wallpaperKey(wallpaper);
  const on = useDesktop((value) => wallpaperKey((value.draft ?? value.prefs).wallpaper) === key);
  const busy = useDesktop((value) => value.pending === key);
  return (
    <button type="button" className="wallpaper-setting__tile" aria-pressed={on} aria-label={label} title={label} onClick={() => void setWallpaper(wallpaper)}>
      {children}
      {busy ? <span className="wallpaper-setting__spin" /> : null}
    </button>
  );
}

function Builtins() {
  const random = useDesktop((value) => (value.draft ?? value.prefs).wallpaper.kind === 'random');
  const url = useDesktop((value) => {
    const wallpaper = (value.draft ?? value.prefs).wallpaper;
    if (wallpaper.kind !== 'random') return null;
    return value.draftPreviewUrl ?? (value.prefs.wallpaper.kind === 'random' ? value.shownUrl : null);
  });
  const shown = useDesktop((value) => value.draftPreviewPhoto ?? (value.prefs.wallpaper.kind === 'random' ? value.shownPhoto : null));
  const rolling = useDesktop((value) => value.pending === 'random');
  return (
    <>
      <div className="wallpaper-setting__grid">
        <Tile label={i18n('Random photo, a new one each load')} wallpaper={{ kind: 'random' }}>
          {url ? <img src={url} alt="" draggable={false} /> : <span className="wallpaper-setting__random" />}
          <span className="wallpaper-setting__mark" aria-hidden>↻</span>
        </Tile>
        <Tile label={i18n('Default')} wallpaper={{ kind: 'default' }}><span className="wallpaper-setting__default" /></Tile>
        {PRESETS.map((preset) => (
          <Tile key={preset.id} label={i18n(preset.name)} wallpaper={{ kind: 'preset', id: preset.id }}>
            <span style={{ background: preset.css }} />
          </Tile>
        ))}
      </div>
      {random ? (
        <div className="wallpaper-setting__actions">
          <button type="button" className="wallpaper-setting__btn" disabled={rolling} onClick={() => void nextRandom()}>{rolling ? '…' : i18n('Next')}</button>
          <button type="button" className="wallpaper-setting__btn" disabled={!shown} title={i18n('Keep this photo as the wallpaper')} onClick={keepRandom}>{i18n('Keep')}</button>
        </div>
      ) : null}
    </>
  );
}

function Thumb({ photo }: { photo: Photo }) {
  return <img src={thumbUrl(photo.id)} alt="" referrerPolicy="no-referrer" loading="lazy" draggable={false} />;
}

function Photos() {
  const more = useDesktop((value) => value.more);
  const moreBusy = useDesktop((value) => value.moreBusy);
  const error = useDesktop((value) => value.error);
  const wallpaper = useDesktop((value) => (value.draft ?? value.prefs).wallpaper);
  const credit = useDesktop((value) => {
    const current = value.draft ?? value.prefs;
    if (current.wallpaper.kind === 'photo') return current.wallpaper.photo;
    return value.draftPreviewPhoto ?? value.shownPhoto;
  });
  const photos = [...PHOTOS, ...more];
  if (wallpaper.kind === 'photo' && !photos.some((photo) => photo.id === wallpaper.photo.id)) photos.unshift(wallpaper.photo);
  const remote = wallpaper.kind === 'random' || wallpaper.kind === 'photo';
  return (
    <>
      <div className="wallpaper-setting__grid">
        {photos.map((photo) => (
          <Tile key={photo.id} label={i18n('Photo by {0}', photo.author)} wallpaper={{ kind: 'photo', photo }}>
            <Thumb photo={photo} />
          </Tile>
        ))}
        <button type="button" className="wallpaper-setting__more" title={i18n('More photos')} aria-label={i18n('More photos')} disabled={moreBusy} onClick={() => void morePhotos()}>
          {moreBusy ? '…' : '↻'}
        </button>
      </div>
      {error ? <p className="wallpaper-setting__warn" role="status">{error}</p> : null}
      <p className="wallpaper-setting__note">
        {credit && remote ? <>{i18n('Photo by')}{' '}<a href={photoLink(credit)} target="_blank" rel="noreferrer">{credit.author}</a>{' '}{i18n('on Unsplash.')}{' '}</> : null}
        {i18n('Photos come from')}{' '}<a href="https://picsum.photos/" target="_blank" rel="noreferrer">Lorem Picsum</a>{' '}
        {i18n(remote ? 'which this page contacts on every load; Default and the presets make no request.' : 'contacted only while this section is open.')}
      </p>
    </>
  );
}

function PhotoOptions() {
  const photo = useDesktop((value) => {
    const kind = (value.draft ?? value.prefs).wallpaper.kind;
    return kind === 'photo' || kind === 'random';
  });
  const dim = useDesktop((value) => (value.draft ?? value.prefs).dim);
  const blur = useDesktop((value) => (value.draft ?? value.prefs).blur);
  if (!photo) return null;
  const pct = Math.round(dim * 100);
  const max = Math.round(DIM_MAX * 100);
  return (
    <>
      <H3>{i18n('Photo')}</H3>
      <div className="wallpaper-setting__sliders">
        <div className="wallpaper-setting__slider">
          <div>
            <label htmlFor="desktop-dim">{i18n('Dim')}</label>
            <output htmlFor="desktop-dim">{pct}%</output>
          </div>
          <input id="desktop-dim" type="range" min={0} max={max} step={5} value={pct} onChange={(event) => setDim(Number(event.currentTarget.value) / 100)} />
        </div>
        <Check checked={blur} onChange={(value) => setBlur(value)}>{i18n('Blur')}</Check>
      </div>
    </>
  );
}

export function WallpaperSetting() {
  const persistError = useDesktop((value) => value.persistError);
  useEffect(() => { ensureDesktop(); }, []);
  return (
    <div className="wallpaper-setting">
      {persistError ? <p className="wallpaper-setting__warn" role="status">{persistError}</p> : null}
      <H3>{i18n('Wallpaper')}</H3>
      <Builtins />
      <H3>{i18n('Photos')}</H3>
      <Photos />
      <PhotoOptions />
    </div>
  );
}

