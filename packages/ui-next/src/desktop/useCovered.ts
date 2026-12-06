import { useCompact } from './compact';
import { useContainerSession } from '../containers/session';

export function useCovered() {
  const session = useContainerSession();
  const compact = useCompact();
  return !compact && (session?.containers.some((win) => win.maximized && !win.minimized && !win.closing) ?? false);
}
