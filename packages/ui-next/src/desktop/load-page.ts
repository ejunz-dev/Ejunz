import type { PageData } from '../context/page-data';
import { endpoints } from '../globals';
import { isSudoUrl } from '../components/sudo/sudo';

const SHELL_KEYS = ['navItems', 'apps', 'navDropdown', 'groupspaceItems', 'localeList', 'settingsFamilies', 'settingsItems', 'settingsSystemFamilies', 'containerRoutes', 'joinedDomains', 'domain', 'domainId', 'navBrandUrl', 'navBrandLogo', 'desktopColumns', 'desktopPrefs', 'dockPins'];

export class PageRedirectError extends Error {
  constructor(readonly url: string) {
    super('redirect');
  }
}

export async function loadPage(url: string, shell: PageData, options: { followRedirect?: boolean } = {}): Promise<PageData> {
  const ep = endpoints[0] || window.location.origin;
  const reqUrl = new URL(url, ep).href;
  const response = await fetch(reqUrl, {
    headers: {
      Accept: 'application/json',
      'x-ejunz-inject': 'uicontext,usercontext,pagename',
    },
  });
  if (response.redirected) {
    if (options.followRedirect !== false) window.location.href = response.url;
    throw new PageRedirectError(response.url);
  }
  const redirect = response.headers.get('x-ejunz-redirect');
  if (redirect) {
    const redirectUrl = new URL(redirect, reqUrl).href;
    if (options.followRedirect !== false) window.location.href = redirectUrl;
    throw new PageRedirectError(redirectUrl);
  }
  if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
  const body = await response.json();
  if (typeof body?.url === 'string' && isSudoUrl(body.url)) {
    const redirectUrl = new URL(body.url, reqUrl).href;
    if (options.followRedirect !== false) window.location.href = redirectUrl;
    throw new PageRedirectError(redirectUrl);
  }
  const name = response.headers.get('x-ejunz-page') || '';
  const template = response.headers.get('x-ejunz-template') || '';
  const { UiContext, UserContext, ...pageArgs } = body as Record<string, any>;
  const previous = shell.args.UiContext || {};
  const nextUi = UiContext && typeof UiContext === 'object' ? { ...UiContext } : { ...previous };
  for (const key of SHELL_KEYS) {
    if (nextUi[key] === undefined && previous[key] !== undefined) nextUi[key] = previous[key];
  }
  return {
    name,
    template,
    url,
    args: {
      ...pageArgs,
      UiContext: nextUi,
      UserContext: UserContext && typeof UserContext === 'object' ? UserContext : shell.args.UserContext,
    },
  };
}
