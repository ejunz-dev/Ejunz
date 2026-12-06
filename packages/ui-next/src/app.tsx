import { Suspense, useMemo, useSyncExternalStore } from 'react';
import DefaultLayout from './components/layout';
import { usePageData } from './context/page-data';
import { defineSlot } from './registry';
import { containerForPage } from './registry/container';
import { SlotErrorBoundary } from './registry/error-boundary';
import { i18n } from './service/i18n';
import { store } from './registry/store';
import { ContainerHost } from './containers/ContainerHost';
import { Spinner } from './components/spinner';

function Loading() {
  return (
    <div
      role="status"
      aria-label={i18n('Loading...')}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 100,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '1rem',
        background: 'transparent',
        color: 'var(--web-muted-fg)',
        fontSize: '1rem',
      }}
    >
      <Spinner size="lg" aria-hidden />
      <span>{i18n('Loading...')}</span>
    </div>
  );
}

const App = defineSlot('app:root', () => {
  const { name, template, args } = usePageData();

  const isError = !!(args as Record<string, unknown>).error;

  const [slotName, entry, registeredContainer] = useMemo(() => {
    if (isError) {
      return ['page:error', store.getDefault('page:error'), undefined] as const;
    }
    const templateName = typeof template === 'string' ? template.replace(/\.html$/, '') : null;
    const route = templateName || name;
    const registeredContainer = containerForPage(route);
    if (registeredContainer) {
      const slot = `container:${registeredContainer.name}` as const;
      const templateEntry = templateName
        ? store.getDefault(`page:${templateName}` as `page:${string}`)
        : undefined;
      const pageEntry = templateEntry || store.getDefault(`page:${name}` as `page:${string}`);
      if (import.meta.env.DEV) console.log(`[ui-next] using container slot "${slot}" for page "${name}"`);
      return [slot, pageEntry, registeredContainer] as const;
    }
    if (templateName) {
      const templateSlot = `page:${templateName}` as `page:${string}`;
      const templateEntry = store.getDefault(templateSlot);
      if (templateEntry) {
        if (import.meta.env.DEV) {
          console.log(`[ui-next] using template "${templateName}" for page "${name}"`);
        }
        return [templateSlot, templateEntry, undefined] as const;
      }
    }
    const slot = `page:${name}` as `page:${string}`;
    if (import.meta.env.DEV) {
      console.log(`[ui-next] using page slot "${slot}"`);
    }
    return [slot, store.getDefault(slot), undefined] as const;
  }, [args.UiContext, name, template, isError]);

  const [subscribe, getSnapshot] = useMemo(() => [
    (cb: () => void) => store.subscribe(slotName, cb),
    () => store.getVersion(slotName),
  ], [slotName]);

  useSyncExternalStore(subscribe, getSnapshot);

  if (!entry && !registeredContainer) {
    return (
      <div>
        {i18n('Page not found:')} <code>{name}</code>
      </div>
    );
  }

  const layout = entry?.layout ?? 'plain';
  const Layout = store.getDefault(`layout:${layout}`) ?? store.getDefault('layout:plain') ?? DefaultLayout;
  const Page = entry?.Page;
  const Container = registeredContainer?.Component;
  const shellOwnsPage = layout === 'desktop';

  return (
    <SlotErrorBoundary slotName={slotName} label="renderer">
      <Suspense fallback={null}>
        <Layout>
          {shellOwnsPage || !Page ? null : Container && layout === 'plain' ? (
            <ContainerHost />
          ) : (
            <Suspense fallback={<Loading />}>
              {Container ? <Container><Page /></Container> : <Page />}
            </Suspense>
          )}
        </Layout>
      </Suspense>
    </SlotErrorBoundary>
  );
});

export default App;
