import type { ReactNode } from 'react';

export function DomainManageLayout({ children }: { children: ReactNode }) {
  return (
    <main className="domain-admin" style={{ display: 'grid', gap: '1.25rem', width: 'min(1200px, calc(100% - 2rem))', margin: '1.5rem auto 2rem' }}>
      {children}
    </main>
  );
}
