import { Suspense, useMemo, useSyncExternalStore } from 'react';
import DefaultLayout from './components/layout';
import { usePageData } from './context/page-data';
import { defineSlot } from './registry';
import { SlotErrorBoundary } from './registry/error-boundary';
import { i18n } from './i18n';
import { store } from './registry/store';
import './components/loading.css';

function Loading() {
  return (
    <div className="uix-loading" role="status" aria-label={i18n('Loading...')}>
      <span className="uix-loading__spinner" aria-hidden="true" />
      <span className="uix-loading__text">{i18n('Loading...')}</span>
    </div>
  );
}

const App = defineSlot('app:root', () => {
  const { name, template, args } = usePageData();

  const isError = !!(args as Record<string, unknown>).error;

  const [slotName, entry] = useMemo(() => {
    if (isError) {
      return ['page:error', store.getDefault('page:error')] as const;
    }
    const templateName = typeof template === 'string' ? template.replace(/\.html$/, '') : null;
    if (templateName) {
      const templateSlot = `page:${templateName}` as `page:${string}`;
      const templateEntry = store.getDefault(templateSlot);
      if (templateEntry) {
        if (import.meta.env.DEV) {
          console.log(`[ui-next] using template "${templateName}" for page "${name}"`);
        }
        return [templateSlot, templateEntry] as const;
      }
    }
    const slot = `page:${name}` as `page:${string}`;
    if (import.meta.env.DEV) {
      console.log(`[ui-next] using page slot "${slot}"`);
    }
    return [slot, store.getDefault(slot)] as const;
  }, [name, template, isError]);

  const [subscribe, getSnapshot] = useMemo(() => [
    (cb: () => void) => store.subscribe(slotName, cb),
    () => store.getVersion(slotName),
  ], [slotName]);

  useSyncExternalStore(subscribe, getSnapshot);

  if (!entry) {
    return (
      <div>
        {i18n('Page not found:')} <code>{name}</code>
      </div>
    );
  }

  const Layout = store.getDefault(`layout:${entry.layout}`) ?? DefaultLayout;
  const { Page } = entry;
  const shellOwnsPage = (entry.layout ?? 'default') === 'default';

  return (
    <SlotErrorBoundary slotName={slotName} label="renderer">
      <Suspense fallback={null}>
        <Layout>
          {shellOwnsPage ? null : (
            <Suspense fallback={<Loading />}>
              <Page />
            </Suspense>
          )}
        </Layout>
      </Suspense>
    </SlotErrorBoundary>
  );
});

export default App;
