import type { ReactNode } from 'react';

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

const glyphs: Record<string, ReactNode> = {
  system: <><circle cx="12" cy="12" r="6.5" /><circle cx="12" cy="12" r="2.5" /><path d="M18.5 12H21M12 18.5V21M5.5 12H3M12 5.5V3M16.6 16.6l1.8 1.8M7.4 16.6l-1.8 1.8M7.4 7.4 5.6 5.6M16.6 7.4l1.8-1.8" /></>,
  desktop: <><rect x="3" y="7" width="13" height="11" rx="1.5" /><path d="M8 7V5.5A1.5 1.5 0 0 1 9.5 4h10A1.5 1.5 0 0 1 21 5.5v8a1.5 1.5 0 0 1-1.5 1.5H16" /></>,
  dock: <><path d="M3 18h18" /><rect x="5" y="7" width="4" height="7" rx="1" /><rect x="10" y="7" width="4" height="7" rx="1" /><rect x="15" y="7" width="4" height="7" rx="1" /></>,
  language: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3Z" /></>,
  theme: <path d="M20.5 15.5A8.5 8.5 0 0 1 8.5 3.5 8.5 8.5 0 1 0 20.5 15.5Z" />,
  keyboard: <><rect x="2.5" y="6" width="19" height="12" rx="2" /><path d="M6.5 10h.01M10 10h.01M14 10h.01M17.5 10h.01M6.5 13h.01M10 13h.01M14 13h.01M17.5 13h.01M8 16h8" /></>,
  about: <><path d="M12 6.5C10.3 5 7.9 4.5 3.5 4.5v14c4.4 0 6.8.5 8.5 2 1.7-1.5 4.1-2 8.5-2v-14c-4.4 0-6.8.5-8.5 2Z" /><path d="M12 6.5v14" /></>,
  account: <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>,
  domain: <><path d="M3 21V6l9-3 9 3v15M3 10h18M8 8h.01M12 8h.01M16 8h.01M8 14h.01M12 14h.01M16 14h.01M8 21v-3h8v3" /></>,
  permission: <><rect x="5" y="11" width="14" height="10" rx="1.5" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>,
  security: <path d="M12 3 19 6v6c0 4.2-2.8 7.2-7 9-4.2-1.8-7-4.8-7-9V6z" />,
  role: <><path d="m12 3 2.4 5 5.5.8-4 3.9.9 5.5-4.8-2.6-4.8 2.6.9-5.5-4-3.9L9.6 8z" /><circle cx="12" cy="12" r="9" /></>,
  join: <><path d="M10 13a5 5 0 0 0 7.1 0l2-2a5 5 0 0 0-7.1-7.1l-1.1 1.1M14 11a5 5 0 0 0-7.1 0l-2 2A5 5 0 0 0 12 20l1.1-1.1" /></>,
  page: <><path d="M6 3h8l4 4v14H6z" /><path d="M14 3v5h5M9 12h6M9 16h6" /></>,
};

function iconName(name: string): string {
  const key = name.toLowerCase();
  if (/permission/.test(key)) return 'permission';
  if (/security/.test(key)) return 'security';
  if (/role/.test(key)) return 'role';
  if (/join|invite|application/.test(key)) return 'join';
  if (/language/.test(key)) return 'language';
  if (/keyboard/.test(key)) return 'keyboard';
  if (/theme/.test(key)) return 'theme';
  if (/footer|dock/.test(key)) return 'dock';
  if (/desktop/.test(key)) return 'desktop';
  if (/about/.test(key)) return 'about';
  if (/domain_profile/.test(key)) return 'domain';
  if (/system|setting|config|edit|preference/.test(key)) return 'system';
  if (/personal|user|account|profile/.test(key)) return 'account';
  if (/domain|group/.test(key)) return 'domain';
  return 'page';
}

export function SettingsIcon({ name, size = 16, className }: IconProps & { name: string }) {
  return <Icon size={size} className={className}>{glyphs[iconName(name)] || glyphs.page}</Icon>;
}

export function BackIcon({ size = 15, className }: IconProps) {
  return <Icon size={size} className={className}><path d="M19 12H5M12 19l-7-7 7-7" /></Icon>;
}

export function ForwardIcon({ size = 15, className }: IconProps) {
  return <Icon size={size} className={className}><path d="M5 12h14M12 5l7 7-7 7" /></Icon>;
}
