import { Component, Suspense, useEffect, useLayoutEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { NavigationProvider } from './components/navigation/context';
import { Notification } from './components/notification';
import { PageDataProvider } from './context/page-data';
import { RouterProvider } from './context/router';

type CatalogEntry = { name: string; path: string };
type ComponentModule = Record<string, unknown>;
type PageModuleLoader = () => Promise<ComponentModule>;

const componentModules = import.meta.glob('./components/**/*.tsx', { eager: true }) as Record<string, ComponentModule>;
const pageLoaders = import.meta.glob('./pages/**/*.tsx') as Record<string, PageModuleLoader>;
const dialogLike = new Set([
  'BaseDetailApp', 'BaseDetailSettingsDialog', 'BaseDetailAiTutor', 'BaseDetailCardDrawer', 'BaseDetailCardEditDialog',
  'BaseDetailConfirmDialog', 'BaseDetailProblemEditDialog', 'BaseDetailProblemEditor',
  'BaseDetailProblemForm', 'BaseDetailSemanticSearch', 'BaseDetailTreeDrawer', 'EditableProblem',
  'HitokotoWidget', 'LessonApp', 'LessonNotesPanel', 'LessonProblem', 'LessonTagPanel', 'UploadProgressDialog',
]);

class PreviewBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error) {
    console.error('[ui-next catalog preview]', error);
  }

  render() {
    return this.state.failed
      ? <div className="preview-unavailable">This preview needs its host page data to render.</div>
      : this.props.children;
  }
}

function moduleFor(entry: CatalogEntry) {
  const suffix = entry.path.replace(/^src\//, '');
  const key = Object.keys(componentModules).find((candidate) => candidate.endsWith(`/${suffix}`));
  return key ? componentModules[key] : undefined;
}

function componentFor(entry: CatalogEntry, source: ComponentModule | undefined): ComponentType<any> | undefined {
  const value = source?.[entry.name] ?? source?.default;
  return typeof value === 'function' || (value && typeof value === 'object') ? value as ComponentType<any> : undefined;
}

function ComponentPreview({ entry }: { entry: CatalogEntry }) {
  const source = moduleFor(entry);
  const ComponentView = componentFor(entry, source);
  const previewRef = useRef<HTMLDivElement | null>(null);
  const lastDemoAt = useRef(0);
  const [previewScale, setPreviewScale] = useState(1);
  const demo = (action: string) => {
    lastDemoAt.current = performance.now();
    void Notification.info(`Demo: ${action}`);
  };

  useLayoutEffect(() => {
    const node = previewRef.current;
    const stage = node?.closest<HTMLElement>('.component-detail-stage');
    if (!node || !stage) return undefined;
    const fit = () => {
      const styles = getComputedStyle(stage);
      const availableWidth = stage.clientWidth - Number.parseFloat(styles.paddingLeft) - Number.parseFloat(styles.paddingRight);
      const availableHeight = stage.clientHeight - Number.parseFloat(styles.paddingTop) - Number.parseFloat(styles.paddingBottom);
      const naturalWidth = node.scrollWidth;
      const naturalHeight = node.scrollHeight;
      const next = Math.min(1, availableWidth / Math.max(1, naturalWidth), availableHeight / Math.max(1, naturalHeight));
      setPreviewScale(Number.isFinite(next) ? Math.min(1, Math.max(.2, next)) : 1);
    };
    fit();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
    observer?.observe(node);
    observer?.observe(stage);
    window.addEventListener('resize', fit);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', fit);
    };
  }, [entry.name]);

  useEffect(() => {
    const node = previewRef.current;
    if (!node) return undefined;
    const onClick = (event: Event) => {
      const target = (event.target as HTMLElement | null)?.closest('button, [role="button"]');
      if (!target || target.hasAttribute('data-demo-silent')) return;
      const firedAt = lastDemoAt.current;
      window.setTimeout(() => {
        if (lastDemoAt.current !== firedAt) return;
        const label = (target.getAttribute('aria-label') || target.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40);
        if (/add|new|create/i.test(label)) demo('a new item form would open here.');
        else if (/delete|remove|trash/i.test(label)) demo('this item would be removed here.');
        else if (/save/i.test(label)) demo('the changes would be saved here.');
        else if (label) demo(`“${label}” would run here.`);
        else demo('this action would run here.');
      }, 0);
    };
    node.addEventListener('click', onClick, true);
    return () => node.removeEventListener('click', onClick, true);
  }, [entry.name]);

  useLayoutEffect(() => {
    if (!dialogLike.has(entry.name)) return undefined;
    const body = document.body;
    body.classList.add('component-preview-modal');
    const update = () => {
      const stage = document.querySelector<HTMLElement>('.component-detail-stage');
      if (!stage) return;
      const rect = stage.getBoundingClientRect();
      const tabs = document.querySelector<HTMLElement>('.component-detail-tabs');
      const top = tabs ? Math.max(rect.top, tabs.getBoundingClientRect().bottom) : rect.top;
      body.style.setProperty('--preview-modal-top', `${top}px`);
      body.style.setProperty('--preview-modal-left', `${rect.left}px`);
      body.style.setProperty('--preview-modal-right', `${Math.max(0, document.documentElement.clientWidth - rect.right)}px`);
      body.style.setProperty('--preview-modal-width', `${rect.width}px`);
      body.style.setProperty('--preview-modal-height', `${Math.max(0, rect.bottom - top)}px`);
    };
    const stage = document.querySelector<HTMLElement>('.component-detail-stage');
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    if (stage) observer?.observe(stage);
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    let frame = window.requestAnimationFrame(function tick() { update(); frame = window.requestAnimationFrame(tick); });
    return () => {
      window.cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
      body.classList.remove('component-preview-modal');
      for (const name of ['top', 'left', 'right', 'width', 'height']) body.style.removeProperty(`--preview-modal-${name}`);
    };
  }, [entry.name]);

  if (entry.name === 'Notification') return <button type="button" className="demo-trigger" data-demo-silent onClick={() => { lastDemoAt.current = performance.now(); void Notification.success('Preview action'); }}>Show success toast</button>;
  if (!ComponentView) return <div className="preview-unavailable">No renderable export found in this module.</div>;

  const props = {
    title: 'A thoughtful starting point',
    description: 'A real ui-next component, rendered with sample data.',
    content: 'A concise text sample that demonstrates typography and spacing.',
    children: <span>Clear content, ready to adapt.</span>,
    label: 'Project name',
    name: 'project-name',
    value: 'A small, useful detail',
    onChange: () => undefined,
    onClick: () => demo('the action would run here.'),
    onSelect: () => undefined,
    onRemove: () => demo('the item would be removed here.'),
    query: async (text: string) => [{ key: 'ui-next', label: 'ui-next', hint: `Matches “${text}”` }],
    selected: ['React'],
    placeholder: 'Search components',
    href: '#component-preview',
    type: 'info',
    open: true,
    onClose: () => demo('this dialog would close here.'),
    onCancel: () => demo('this dialog would close here.'),
    onConfirm: () => demo('the action would be confirmed here.'),
    onSave: () => demo('the changes would be saved here.'),
    onToggle: () => demo('the item would be toggled here.'),
    onToggleTree: () => demo('the tree would be toggled here.'),
    onShare: () => demo('a share link would be copied here.'),
    onOpenSettings: () => demo('settings would open here.'),
    onOpenDisplaySettings: () => demo('display settings would open here.'),
    onSearchClick: () => demo('search would open here.'),
    onAiTutorClick: () => demo('the AI tutor would open here.'),
    onEditClick: () => demo('the editor would open here.'),
    onStartLearningClick: () => demo('a learning session would start here.'),
    onPosChange: () => undefined,
    onClickSave: () => demo('the changes would be saved here.'),
    onResize: () => undefined,
    onCountChange: () => undefined,
    onGraded: () => demo('the answer would be graded here.'),
    onSkip: () => demo('the problem would be skipped here.'),
    onEdit: () => demo('a new item form would open here.'),
    onEditCard: () => demo('the card editor would open here.'),
    onEditProblem: () => demo('the problem editor would open here.'),
    onEditTags: () => demo('the tag picker would open here.'),
    onDetail: () => demo('the detail view would open here.'),
    onCardNav: () => demo('card navigation would open here.'),
    onApplyFilters: () => demo('the filters would be applied here.'),
    onClearFilters: () => demo('the filters would be cleared here.'),
    onReorderUp: () => demo('the item would move up here.'),
    onReorderDown: () => demo('the item would move down here.'),
    onTreeOpen: () => demo('the tree would open here.'),
    onSearchOpen: () => demo('search would open here.'),
    onOpenChange: () => demo('the panel would open here.'),
    onRevealChange: () => demo('the answer visibility would change here.'),
    rootNodeId: 'demo-node',
    node: { id: 'demo-node', text: 'A sample node', order: 0 },
    nodeLabel: 'Delete “A sample card”? This action cannot be undone.',
    dirty: true,
    posX: 24,
    posY: 24,
    status: 'connected',
    viewerCount: 2,
    viewers: [],
    tags: ['Design', 'Design/Systems', 'Research'],
    availableTags: ['Design', 'Design/Systems', 'Research'],
    variant: entry.name === 'BaseDetailFilterTagGroup' ? 'card' : 'primary',
    filters: { filterNode: '', filterCard: '', filterProblem: '', filterCardTag: '', filterProblemTag: '' },
    matchedCount: 3,
    problems: [],
    themeStyles: {
      borderPrimary: '#dce3e8', bgPrimary: '#fff', bgSecondary: '#f5f7f8',
      textPrimary: '#17212b', textSecondary: '#71808d', textTertiary: '#8996a0',
      success: '#15803d', warning: '#a65c14',
    },
    index: 0,
    cardId: 'demo-card',
    borderColor: '#dce3e8',
    borderStyle: 'solid',
    isNew: false,
    isEdited: false,
    originalProblem: { pid: 'demo-problem', title: 'What makes a useful component?', type: 'single', options: ['A clear purpose', 'More decoration'], answer: 0 },
    onUpdate: () => undefined,
    onDelete: () => undefined,
    getBaseUrl: () => '#',
    availableCardTags: ['Design', 'Research'],
    availableProblemTags: ['Research'],
    nodes: [{ id: 'demo-node', text: 'Design system', order: 0 }],
    edges: [],
    rootNodeIds: ['demo-node'],
    nodeCardsMap: { 'demo-node': [{ docId: 'demo-card', title: 'A sample card', content: 'A short preview of card content.', nodeId: 'demo-node', problems: [] }] },
    expandedNodes: new Set(['demo-node']),
    selectedNodeId: 'demo-node',
    selectedCardId: 'demo-card',
    selectedProblemId: null,
    onToggle: () => undefined,
    onSelectCard: () => undefined,
    onSelectNode: () => undefined,
    onSelectProblem: () => undefined,
    displaySettings: {},
    drawerWidth: 320,
    card: { docId: 'demo-card', title: 'A sample card', content: 'A short preview of card content.', nodeId: 'demo-node', problems: [] },
    problem: { pid: 'demo-problem', title: 'What makes a useful component?', type: 'single', options: ['A clear purpose', 'More decoration'], answer: 0 },
    domainId: 'system',
    baseDocId: 'demo-base',
    docId: 'demo-base',
    settings: {},
    saving: false,
    fileLabel: 'component-library.zip',
    filePercent: 68,
    uploadLabel: 'Uploading assets',
    uploadPercent: 42,
  };

  let preview: ReactNode;
  switch (entry.name) {
    case 'Button':
      preview = <div className="button-samples"><ComponentView>Default</ComponentView><ComponentView variant="primary">Primary</ComponentView><ComponentView variant="ghost">Quiet</ComponentView></div>;
      break;
    case 'Card':
      preview = <ComponentView title="A sample card" description="A short description that explains the content."><p className="demo-copy">Card content lives here.</p></ComponentView>;
      break;
    case 'Field':
      preview = <ComponentView label="Project name" name="project-name" value="A small, useful detail" onChange={() => undefined} placeholder="Example project" />;
      break;
    case 'Tag':
      preview = <div className="tag-samples"><ComponentView>Design</ComponentView><ComponentView>System</ComponentView><ComponentView href="#component-preview">Linked tag</ComponentView></div>;
      break;
    case 'List': {
      const Item = source?.ListItem as ComponentType<any> | undefined;
      preview = <ComponentView>{Item ? <><Item title="Getting started" meta="4 min" /><Item title="Building a page" meta="8 min" /><Item title="Design tokens" meta="Updated" /></> : null}</ComponentView>;
      break;
    }
    case 'ListItem':
      preview = <ComponentView title="A linked list item" href="#component-preview" meta="Updated today" />;
      break;
    case 'AutoComplete':
      preview = <ComponentView {...props} selected={[]} label="Framework" />;
      break;
    case 'NotificationHost':
    case 'NotificationProvider':
      preview = <button type="button" className="demo-trigger" onClick={() => void Notification.success('Your changes are saved.')}>Show success toast</button>;
      break;
    case 'NavigationProvider':
      preview = <ComponentView><span className="demo-copy">Navigation actions are available to nested components.</span></ComponentView>;
      break;
    case 'MarkdownEditor':
      preview = <ComponentView value={'## A sample document\n\nEdit this example to see the editor in action.'} onChange={() => undefined} />;
      break;
    case 'BaseDetailFilterTagGroup':
      preview = <ComponentView {...props} onChange={() => undefined} />;
      break;
    case 'BaseDetailProblemTagPicker':
      preview = <ComponentView value={['Design']} availableTags={['Design', 'Design/Systems', 'Research']} onChange={() => undefined} />;
      break;
    case 'LessonTagPanel': {
      const problem = { pid: 'demo-problem', title: 'What makes a useful component?', type: 'single', options: ['A clear purpose', 'More decoration'], answer: 0, tags: ['Design'] };
      preview = <ComponentView
        open
        problem={problem}
        cardId="demo-card"
        cardProblems={[problem]}
        domainId="system"
        baseDocId={1}
        registry={['Design', 'Research']}
        canEdit={false}
        onClose={() => undefined}
        onRegistryChange={() => undefined}
        onProblemsChange={() => undefined}
      />;
      break;
    }
    default:
      preview = <ComponentView {...props} />;
  }

  return <PreviewBoundary key={entry.path}><div
    ref={previewRef}
    className={`runtime-preview runtime-preview--${entry.name}`}
    style={previewScale < 1 ? { transform: `scale(${previewScale})`, transformOrigin: 'center center' } : undefined}
  >
    <PageDataProvider initial={{
      name: 'desktop',
      template: '',
      url: window.location.pathname,
      args: {
        UserContext: { _id: 1, uname: 'Preview user', username: 'Preview user', domainId: 'system', role: 'admin', priv: -1, theme: 'light', viewLang: 'en' },
        UiContext: { cdn_prefix: '/', url_prefix: '/', ws_prefix: '/', domainId: 'system', domain: { _id: 'system', name: 'Ejunz', host: [] }, navItems: [], navDropdown: { items: [] }, groupspaceActions: [], groupspaceVisible: false, navBrandUrl: '/' },
        roles: [], users: [], sessions: [], authenticators: [],
      },
    }}>
      <RouterProvider><NavigationProvider>{preview}</NavigationProvider></RouterProvider>
    </PageDataProvider>
  </div></PreviewBoundary>;
}

function PagePreview({ entry }: { entry: CatalogEntry }) {
  const [PageView, setPageView] = useState<ComponentType<any> | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const previewRef = useRef<HTMLDivElement | null>(null);
  const [previewScale, setPreviewScale] = useState(1);

  useEffect(() => {
    let active = true;
    setPageView(null);
    setUnavailable(false);
    const suffix = entry.path.replace(/^src\//, '');
    const key = Object.keys(pageLoaders).find((candidate) => candidate.endsWith(`/${suffix}`));
    const loader = key ? pageLoaders[key] : undefined;
    if (!loader) {
      setUnavailable(true);
      return () => { active = false; };
    }
    void loader().then((module) => {
      if (!active) return;
      const value = module?.default;
      if (typeof value === 'function') setPageView(() => value as ComponentType<any>);
      else setUnavailable(true);
    }).catch(() => { if (active) setUnavailable(true); });
    return () => { active = false; };
  }, [entry]);

  useLayoutEffect(() => {
    const node = previewRef.current;
    const stage = node?.closest<HTMLElement>('.component-detail-stage');
    if (!node || !stage || !PageView) return undefined;
    const fit = () => {
      const styles = getComputedStyle(stage);
      const availableWidth = stage.clientWidth - Number.parseFloat(styles.paddingLeft) - Number.parseFloat(styles.paddingRight);
      const availableHeight = stage.clientHeight - Number.parseFloat(styles.paddingTop) - Number.parseFloat(styles.paddingBottom);
      const naturalWidth = node.scrollWidth;
      const naturalHeight = node.scrollHeight;
      const next = Math.min(1, availableWidth / Math.max(1, naturalWidth), availableHeight / Math.max(1, naturalHeight));
      setPreviewScale(Number.isFinite(next) ? Math.min(1, Math.max(.2, next)) : 1);
    };
    fit();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
    observer?.observe(node);
    observer?.observe(stage);
    window.addEventListener('resize', fit);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', fit);
    };
  }, [entry.name, PageView]);

  if (unavailable) return <div className="preview-unavailable">No renderable default export found in this page.</div>;
  if (!PageView) return <div className="nodes-tree-empty" role="status">Loading the page preview…</div>;

  const pageName = entry.name.replace(/\.tsx$/, '');
  return <PreviewBoundary key={entry.path}><div
    ref={previewRef}
    className={`runtime-preview runtime-preview--page runtime-preview--${entry.name}`}
    style={previewScale < 1 ? { transform: `scale(${previewScale})`, transformOrigin: 'center center' } : undefined}
  >
    <PageDataProvider initial={{
      name: pageName,
      template: '',
      url: `/${pageName}`,
      args: {
        UserContext: { _id: 1, uname: 'Preview user', username: 'Preview user', domainId: 'system', role: 'admin', priv: -1, theme: 'light', viewLang: 'en' },
        UiContext: { cdn_prefix: '/', url_prefix: '/', ws_prefix: '/', domainId: 'system', domain: { _id: 'system', name: 'Ejunz', host: [] }, navItems: [], navDropdown: { items: [] }, groupspaceActions: [], groupspaceVisible: false, desktopColumns: [], navBrandUrl: '/' },
        roles: [], users: [], sessions: [], authenticators: [],
      },
    }}>
      <RouterProvider><NavigationProvider><Suspense fallback={<div className="nodes-tree-empty">Loading…</div>}><PageView /></Suspense></NavigationProvider></RouterProvider>
    </PageDataProvider>
  </div></PreviewBoundary>;
}

export function CatalogPreview({ entry, kind }: { entry: CatalogEntry; kind: 'components' | 'pages' }) {
  return kind === 'components' ? <ComponentPreview entry={entry} /> : <PagePreview entry={entry} />;
}
