import type { PropsWithChildren } from 'react';
import './groupspace-container.css';

export default function GroupspaceContainer({ children }: PropsWithChildren) {
  return <div className="desk-groupspace-container">{children}</div>;
}
