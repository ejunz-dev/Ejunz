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

export function MetaIcon({ icon, title, size = 18, className }: IconProps & { icon?: IconSource; title: string }) {
  if (icon && 'src' in icon) {
    const src = safeIconSrc(icon.src);
    if (src) return <img src={src} alt="" aria-hidden="true" width={size} height={size} draggable={false} className={className} />;
  }
  const text = icon && 'text' in icon ? icon.text.trim() : '';
  const fallback = title.trim().slice(0, 1).toUpperCase() || '?';
  return <span aria-hidden="true" className={className} style={{ fontSize: Math.round(size * 0.8), lineHeight: 1 }}>{text || fallback}</span>;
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
