import { after, before, intercept, patch, replace, wrap } from './interceptors';
import { registerLayout } from './layout';
import { registerPage } from './page';
import { registerContainer } from './container';
import { registerEjunzPages } from '../pages';
import { registerEjunzContainers } from '../containers';

export interface PluginAPI {
  intercept: typeof intercept;
  before: typeof before;
  after: typeof after;
  patch: typeof patch;
  replace: typeof replace;
  wrap: typeof wrap;
  registerPage: typeof registerPage;
  registerContainer: typeof registerContainer;
  registerEjunzPages: typeof registerEjunzPages;
  registerEjunzContainers: typeof registerEjunzContainers;
  registerLayout: typeof registerLayout;
}

export function createPluginAPI(): PluginAPI {
  return {
    intercept, before, after, patch, replace, wrap,
    registerPage, registerContainer, registerLayout,
    registerEjunzPages, registerEjunzContainers,
  };
}

export interface PluginDefinition {
  name: string;
  setup: (api: PluginAPI) => (() => void) | void;
}

export function installPlugin(plugin: PluginDefinition): () => void {
  const api = createPluginAPI();
  const cleanup = plugin.setup(api);
  return () => {
    if (cleanup) cleanup();
  };
}
