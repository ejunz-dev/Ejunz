import { registerWindow } from '../registry/window';
import { registerSettingsWindow } from './settings';

export function registerEjunzWindows() {
  registerSettingsWindow();
  registerWindow('sudo', { routes: ['user_sudo', 'sudo_auth'] });
}
