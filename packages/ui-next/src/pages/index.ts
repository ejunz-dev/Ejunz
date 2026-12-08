import { registerPage } from '../registry/page';

export function registerEjunzPages() {
  registerPage('desktop', () => import('./desktop'), { layout: 'desktop' });
  registerPage('desktop_domain', () => import('./desktop_domain'), { layout: 'desktop' });
  registerPage('desktop_security', () => import('./desktop_security'), { layout: 'desktop', container: 'settings' });
  registerPage('desktop_settings', () => import('./desktop_settings'), { layout: 'desktop', container: 'settings' });
  registerPage('domain_dashboard', () => import('./domain_dashboard'), { layout: 'desktop', container: 'settings' });
  registerPage('domain_edit', () => import('./domain_edit'), { layout: 'desktop', container: 'settings' });
  registerPage('domain_group', () => import('./domain_group'), { layout: 'desktop', container: 'settings' });
  registerPage('domain_join_applications', () => import('./domain_join_applications'), { layout: 'desktop', container: 'settings' });
  registerPage('domain_permission', () => import('./domain_permission'), { layout: 'desktop', container: 'settings' });
  registerPage('domain_role', () => import('./domain_role'), { layout: 'desktop', container: 'settings' });
  registerPage('domain_user', () => import('./domain_user'), { layout: 'desktop', container: 'settings' });
  registerPage('groupspace', () => import('./groupspace'), { layout: 'desktop', container: 'groupspace' });
  registerPage('manage_setting', () => import('./manage_setting'), { layout: 'desktop', container: 'settings' });
  registerPage('user_login', () => import('./user_login'), { layout: 'ventura' });
  registerPage('user_sudo', () => import('../components/sudo/UserSudo'), { container: 'sudo', layout: 'desktop'});
  registerPage('user_sudo_redirect', () => import('../components/sudo/UserSudoRedirect'), {container: 'sudo', layout: 'desktop'});
}
