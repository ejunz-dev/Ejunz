import { registerContainer } from '../registry/container';

export function registerEjunzContainers() {
  registerContainer('settings', {
    displayName: 'Settings',
    component: () => import('./SettingsContainer'),
  });
  registerContainer('sudo');
}
