import { registerWindow } from '../../registry/window';

export function registerSettingsWindow() {
  registerWindow('settings', {
  displayName: 'Settings',
  routes: ['manage_setting', 'domain_permission', 'domain_role', 'domain_user'],
  component: () => import('./SettingsWindow'),
  families: [
    { name: 'personal', scope: 'personal', displayName: 'Personal', order: 10 },
    { name: 'personal_desktop', scope: 'personal', parent: 'personal', displayName: 'Desktop', order: 10 },
    { name: 'personal_account', scope: 'personal', parent: 'personal', displayName: 'Account', order: 20 },
  ],
  items: [
    { name: 'desktop', family: 'personal_desktop', section: 'desktop', displayName: 'Desktop', order: 10 },
    { name: 'footer', family: 'personal_desktop', section: 'footer', displayName: 'Dock', order: 20 },
    { name: 'language', family: 'personal_desktop', section: 'language', displayName: 'Language', order: 30 },
    { name: 'theme', family: 'personal_desktop', section: 'theme', displayName: 'Theme', order: 40 },
    { name: 'keyboard', family: 'personal_desktop', section: 'keyboard', displayName: 'Keyboard', order: 50 },
    { name: 'about', family: 'personal_desktop', section: 'about', displayName: 'About', order: 60 },
    { name: 'system_settings', family: 'system_configuration', section: 'system', displayName: 'Server Configuration', order: 25 },
  ],
  pages: [
    {
      page: 'desktop_settings',
      id: 'account',
      family: 'personal_account',
      route: 'desktop_settings',
      params: { category: 'account' },
      displayName: 'Account',
      order: 10,
    },
    {
      page: 'desktop_settings',
      id: 'preferences',
      family: 'personal_account',
      route: 'desktop_settings',
      params: { category: 'preference' },
      displayName: 'Preferences',
      order: 20,
    },
    {
      page: 'desktop_security',
      id: 'security',
      family: 'personal_account',
      displayName: 'Security',
      description: 'Sessions and authenticators',
      order: 30,
    },
    {
      page: 'domain_edit',
      id: 'domain_edit',
      family: 'domain',
      displayName: 'domain_edit',
      order: 15,
    },
    {
      page: 'desktop_settings',
      id: 'domain_profile',
      family: 'domain_profile',
      route: 'desktop_settings',
      params: { category: 'domain' },
      displayName: 'Domain Profile',
    },
  ],
  });
}
