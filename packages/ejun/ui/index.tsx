import type { PluginAPI } from '@ejunz/ui-next';

export function setup(api: PluginAPI) {
    api.registerEjunzPages();
    api.registerEjunzContainers();
}
