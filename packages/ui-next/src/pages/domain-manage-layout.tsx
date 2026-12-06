import type { ReactNode } from 'react';

export function DomainManageLayout({ children }: { children: ReactNode }) {
  return (
    <main style={{ display: 'grid', gap: '1rem', width: 'min(1200px, calc(100% - 2rem))', margin: '1rem auto 2rem' }}>
      {children}
    </main>
  );
}
