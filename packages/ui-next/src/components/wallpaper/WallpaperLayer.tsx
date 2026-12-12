import { useEffect } from 'react';
import { ensureDesktop, PRESETS, useDesktop, wallpaperKey } from './wallpaper';
import '../Dock/wallpaper-layer.css';

export function WallpaperLayer() {
  const prefs = useDesktop((value) => value.prefs);
  const url = useDesktop((value) => value.shownUrl);
  useEffect(() => { ensureDesktop(); }, []);
  const wallpaper = prefs.wallpaper;
  const photo = wallpaper.kind === 'photo' || wallpaper.kind === 'random';
  const presetCss = wallpaper.kind === 'preset' ? PRESETS.find((item) => item.id === wallpaper.id)?.css : undefined;
  const dim = photo ? `linear-gradient(rgb(0 0 0 / ${Math.round(prefs.dim * 100)}%), rgb(0 0 0 / ${Math.round(prefs.dim * 100)}%))` : '';
  const image = photo && url ? `url("${url}") center / cover no-repeat` : '';
  const background = [dim, image, presetCss].filter(Boolean).join(', ') || undefined;
  return (
    <div className="desk-wallpaper" aria-hidden>
      <div
        key={`${wallpaperKey(wallpaper)}:${url ?? ''}:${prefs.blur}`}
        className={`desk-wallpaper__in${prefs.blur && photo ? ' is-blur' : ''}`}
        data-ui-next-backdrop=""
        style={background ? { background } : undefined}
      />
    </div>
  );
}
