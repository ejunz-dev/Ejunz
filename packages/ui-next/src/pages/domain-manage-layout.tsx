import type { ReactNode } from 'react';
import './domain-manage-layout.css';

export function DomainManageLayout({ children }: { children: ReactNode }) {
  return (
    <div className="uix-domain-manage">
      <section className="uix-domain-manage__content">{children}</section>
    </div>
  );
}
