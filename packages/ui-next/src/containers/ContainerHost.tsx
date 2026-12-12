import { useEffect, useRef } from 'react';
import { useBuildUrl } from '../hooks/use-build-url';
import { useContainerSession, ContainerSession } from './session';
import { ContainerFrame } from './UnitContainerFrame';
import { useDocumentTheme } from '../service/theme/useDocumentTheme';
import { WindowSwitcher } from '../desktop/WindowSwitcher';

function ContainerWorkspace() {
  const session = useContainerSession();
  const buildUrl = useBuildUrl();
  const theme = useDocumentTheme();
  const hadContainers = useRef(false);
  const containers = session?.containers || [];

  useEffect(() => {
    if (containers.length) hadContainers.current = true;
    else if (hadContainers.current) window.location.assign(buildUrl('desktop'));
  }, [buildUrl, containers.length]);

  return (
    <div className={`desk-unit theme--${theme}`}>
      <div className="desk-workspace desk-unit__workspace" ref={session?.workspaceRef}>
        {containers.map((win) => <ContainerFrame key={win.id} win={win} />)}
      </div>
      {session?.windowSwitcherOpen ? <WindowSwitcher /> : null}
    </div>
  );
}

export function ContainerHost() {
  return (
    <ContainerSession>
      <ContainerWorkspace />
    </ContainerSession>
  );
}
