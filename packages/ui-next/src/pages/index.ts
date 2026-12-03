import { registerPage } from '../registry/page';

export function registerEjunzPages() {
  registerPage('desktop', () => import('./desktop'), { layout: 'default' });
  registerPage('desktop_domain', () => import('./desktop_domain'));
  registerPage('domain_dashboard', () => import('./domain_dashboard'));
  registerPage('domain_edit', () => import('./domain_edit'));
  registerPage('domain_join_applications', () => import('./domain_join_applications'));
  registerPage('domain_role', () => import('./domain_role'));
  registerPage('domain_user', () => import('./domain_user'));
  registerPage('domain_permission', () => import('./domain_permission'));
  registerPage('domain_group', () => import('./domain_group'));
  registerPage('desktop_settings', () => import('./desktop_settings'));
  registerPage('desktop_security', () => import('./desktop_security'));
  registerPage('base_domain', () => import('./basedomain'));
  registerPage('user_login', () => import('./login'), { layout: 'plain' });
  registerPage('user_sudo', () => import('./user_sudo'));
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
