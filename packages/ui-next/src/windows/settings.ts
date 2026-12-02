import { registerWindow } from '../registry/window';

registerWindow('settings', {
  displayName: 'Settings',
  families: [
    { name: 'personal', scope: 'personal', displayName: 'Personal', order: 10 },
    { name: 'personal_desktop', scope: 'personal', parent: 'personal', displayName: 'Desktop', order: 10 },
    { name: 'personal_account', scope: 'personal', parent: 'personal', displayName: 'Account', order: 20 },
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
      page: 'desktop_settings',
      id: 'domain_profile',
      family: 'domain_profile',
      route: 'desktop_settings',
      params: { category: 'domain' },
      displayName: 'Domain Profile',
    },
  ],
});
