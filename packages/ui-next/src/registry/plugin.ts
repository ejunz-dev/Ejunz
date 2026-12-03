import { after, before, intercept, patch, replace, wrap } from './interceptors';
import { registerLayout } from './layout';
import { registerPage } from './page';
import { registerWindow } from './window';
import { registerEjunzPages } from '../pages';
import { registerEjunzWindows } from '../windows';

export interface PluginAPI {
  intercept: typeof intercept;
  before: typeof before;
  after: typeof after;
  patch: typeof patch;
  replace: typeof replace;
  wrap: typeof wrap;
  registerPage: typeof registerPage;
  registerWindow: typeof registerWindow;
  registerEjunzPages: typeof registerEjunzPages;
  registerEjunzWindows: typeof registerEjunzWindows;
  registerLayout: typeof registerLayout;
}

export function createPluginAPI(): PluginAPI {
  return {
    intercept, before, after, patch, replace, wrap,
    registerPage, registerWindow, registerLayout,
    registerEjunzPages, registerEjunzWindows,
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
