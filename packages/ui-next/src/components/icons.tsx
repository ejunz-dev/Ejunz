import type { ReactNode } from 'react';

export type IconSource = { src: string } | { text: string };

type IconProps = { size?: number; className?: string };

function Icon({ children, size = 16, className }: IconProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      {children}
    </svg>
  );
}

function safeIconSrc(value: string): string | undefined {
  const src = value.trim();
  if (/^(?:\/(?!\/)|\.\.?\/|https?:\/\/|data:image\/(?:png|jpeg|gif|webp);base64,)/i.test(src)) return src;
  return undefined;
}

function colorForTitle(title: string): string {
  let hash = 0;
  for (const character of title) hash = Math.imul(hash, 31) + character.charCodeAt(0) | 0;
  return `hsl(${(hash >>> 0) % 360} 72% 48%)`;
}

export function MetaIcon({ icon, title, size = 18, className, fill = true }: IconProps & { icon?: IconSource; title: string; fill?: boolean }) {
  if (icon && 'src' in icon) {
    const src = safeIconSrc(icon.src);
    if (src) return <img src={src} alt="" aria-hidden="true" width={size} height={size} draggable={false} className={className} />;
  }
  const text = icon && 'text' in icon ? icon.text.trim() : '';
  const fallback = Array.from(title.trim())[0]?.toUpperCase() || '?';
  return <span aria-hidden="true" className={className} style={{ display: 'grid', width: fill ? '100%' : size, height: fill ? '100%' : size, placeItems: 'center', borderRadius: fill ? 'inherit' : Math.round(size * 0.24), backgroundColor: colorForTitle(title), color: '#fff', fontSize: Math.round(size * 0.62), fontWeight: 600, lineHeight: 1 }}>{text || fallback}</span>;
}

export function BackIcon({ size = 15, className }: IconProps) {
  return <Icon size={size} className={className}><path d="M19 12H5M12 19l-7-7 7-7" /></Icon>;
}

export function ForwardIcon({ size = 15, className }: IconProps) {
  return <Icon size={size} className={className}><path d="M5 12h14M12 5l7 7-7 7" /></Icon>;
}

export function GridIcon({ size = 16, className }: IconProps) {
  return <Icon size={size} className={className}>
    <rect x="4" y="4" width="6.5" height="6.5" rx="1.4" />
    <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.4" />
    <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.4" />
    <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.4" />
  </Icon>;
}

export function TeamPeopleIcon({ size = 16, className }: IconProps) {
  return <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true" className={className}>
    <circle cx="8" cy="4" r="1.55" fill="var(--bd-surface)" stroke="currentColor" strokeWidth="1.2" />
    <circle cx="3.55" cy="5.4" r="1.25" fill="var(--bd-surface)" stroke="currentColor" strokeWidth="1.2" />
    <circle cx="12.45" cy="5.4" r="1.25" fill="var(--bd-surface)" stroke="currentColor" strokeWidth="1.2" />
    <path d="M4.6 13.6c.18-2.5 1.32-3.8 3.4-3.8s3.22 1.3 3.4 3.8M1.65 13.4c.1-1.95.85-2.95 2.25-2.95.62 0 1.13.18 1.53.54m8.92 2.41c-.1-1.95-.85-2.95-2.25-2.95-.62 0-1.13.18-1.53.54" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
  </svg>;
}

export function AgentPortraitIcon({ size = 16, className }: IconProps) {
  return <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true" className={className}>
    <circle cx="5.8" cy="5.3" r="2.1" stroke="currentColor" strokeWidth="1.25" />
    <path d="M1.8 13.6c.3-2.4 1.7-3.6 4-3.6 1.7 0 2.9.7 3.5 2" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
    <path d="M12.1 2l.65 1.55 1.55.65-1.55.65-.65 1.55-.65-1.55-1.55-.65 1.55-.65L12.1 2z" fill="currentColor" />
  </svg>;
}

export function SessionBubbleIcon({ size = 16, className }: IconProps) {
  return <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true" className={className}>
    <path d="M2 3.25c0-.69.56-1.25 1.25-1.25h9.5c.69 0 1.25.56 1.25 1.25v6.5c0 .69-.56 1.25-1.25 1.25H7l-3.7 2.2c-.55.33-1.3-.07-1.3-.71V3.25z" stroke="currentColor" strokeWidth="1.25" strokeLinejoin="round" />
    <path d="M5 6.5h.01M8 6.5h.01M11 6.5h.01" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
  </svg>;
}
