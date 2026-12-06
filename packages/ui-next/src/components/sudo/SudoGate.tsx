import { useEffect, useState } from 'react';
import { usePageData } from '../../context/page-data';
import { useContainerSession } from '../../containers/session';
import { hasSudoRequests, installSudoFetch, requestSudo, subscribeSudo } from './sudo';

export function SudoGate() {
  const shell = usePageData();
  const session = useContainerSession();
  const directSudo = (shell.name === 'desktop' ? 'desktop' : (typeof shell.template === 'string' ? shell.template.replace(/\.html$/, '') : '') || shell.name) === 'user_sudo';
  const sudoMethod = String(shell.args.sudoMethod || '').toLowerCase();
  const sudoTarget = typeof shell.args.sudoTarget === 'string' ? shell.args.sudoTarget : '';
  const [open, setOpen] = useState(hasSudoRequests());
  const openSudoContainer = session?.openSudoContainer;

  useEffect(() => installSudoFetch(), []);

  useEffect(() => {
    const update = () => setOpen(hasSudoRequests());
    const unsubscribe = subscribeSudo(update);
    update();
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (open) openSudoContainer?.();
  }, [open, openSudoContainer]);

  useEffect(() => {
    if (!directSudo) return;
    let target = '/';
    try {
      const url = new URL(sudoTarget, window.location.href);
      if (url.origin === window.location.origin) target = `${url.pathname}${url.search}${url.hash}`;
    } catch { /* keep the safe fallback */ }
    history.replaceState(history.state, '', target);
    requestSudo(() => {
      if (sudoMethod === 'get') window.location.assign(target);
    });
  }, [directSudo, sudoMethod, sudoTarget]);

  return null;
}
