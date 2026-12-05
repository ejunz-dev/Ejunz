import { registerPage } from '../registry/page';

export function registerEjunzPages() {
  registerPage('desktop', () => import('./desktop'), { layout: 'desktop' });
  registerPage('desktop_domain', () => import('./desktop_domain'));
  registerPage('domain_dashboard', () => import('./domain_dashboard'), { layout: 'desktop', container: 'settings' });
  registerPage('domain_edit', () => import('./domain_edit'), { layout: 'desktop', container: 'settings' });
  registerPage('domain_join_applications', () => import('./domain_join_applications'), { layout: 'desktop', container: 'settings' });
  registerPage('domain_role', () => import('./domain_role'), { layout: 'desktop', container: 'settings' });
  registerPage('domain_user', () => import('./domain_user'), { layout: 'desktop', container: 'settings' });
  registerPage('domain_permission', () => import('./domain_permission'), { layout: 'desktop', container: 'settings' });
  registerPage('domain_group', () => import('./domain_group'), { layout: 'desktop', container: 'settings' });
  registerPage('desktop_settings', () => import('./desktop_settings'), { layout: 'desktop', container: 'settings' });
  registerPage('desktop_security', () => import('./desktop_security'), { layout: 'desktop', container: 'settings' });
  registerPage('manage_setting', () => import('./manage_setting'), { layout: 'desktop', container: 'settings' });
  registerPage('base_domain', () => import('./basedomain'));
  registerPage('user_login', () => import('./login'), { layout: 'plain' });
  registerPage('user_sudo', () => import('./user_sudo'), { container: 'sudo' });
  registerPage('user_sudo_redirect', () => import('./user_sudo_redirect'));
  registerPage('base_detail', () => import('./base_detail'));
  registerPage('lesson', () => import('./lesson'));
  registerPage('learn_lesson', () => import('./lesson'));
  registerPage('market', () => import('./market'));
  registerPage('agent', () => import('./agent/page'));
  registerPage('agent_workspace', () => import('./agent/page'));
  registerPage('agent_list', () => import('./agent/list'));
  registerPage('ejunz_agent_link', () => import('./agent/link'));
  registerPage('ejunz_agent_status', () => import('./agent/status'));
}
