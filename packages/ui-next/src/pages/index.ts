import { registerPage } from '../registry/page';

export function registerEjunzPages() {
  registerPage('desktop', () => import('./desktop'), { layout: 'desktop' });
  registerPage('manage_setting', () => import('./manage_setting'), { layout: 'desktop', container: 'settings' });
  registerPage('user_login', () => import('./user_login'), { layout: 'ventura' });
  registerPage('user_sudo', () => import('../components/sudo/UserSudo'), { container: 'sudo' });
  registerPage('user_sudo_redirect', () => import('../components/sudo/UserSudoRedirect'));
}
