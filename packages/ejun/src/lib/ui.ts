import { UIInjectableFields } from '../interface';
import { PERM, PRIV } from '../model/builtin';

const trueChecker = () => true;
const Checker = (perm: bigint | bigint[], priv: number | number[], checker: Function = trueChecker) => (handler) => (
    checker(handler)
    && (perm ? handler.user.hasPerm(perm) : true)
    && (priv ? handler.user.hasPriv(priv) : true)
);
type PermPrivChecker = Array<number | bigint | Function | number[] | bigint[]>;
const buildChecker = (...permPrivChecker: PermPrivChecker) => {
    let _priv: number | number[];
    let _perm: bigint | bigint[];
    let checker: Function = trueChecker;
    for (const item of permPrivChecker) {
        if (typeof item === 'function') checker = item;
        else if (typeof item === 'number') _priv = item;
        else if (typeof item === 'bigint') _perm = item;
        else if (item instanceof Array) {
            if (typeof item[0] === 'number') _priv = item as number[];
            else _perm = item as bigint[];
        }
    }
    return Checker(_perm, _priv, checker);
};

export const nodes = new Proxy({}, {
    get(self, key) {
        self[key] ||= [];
        return self[key];
    },
});
export function inject(node: UIInjectableFields, name: string, args: Record<string, any> = {}, ...permPrivChecker: PermPrivChecker) {
    const obj = { name, args: args || {}, checker: buildChecker(...permPrivChecker) };
    const idx = obj.args.before ? nodes[node].findIndex((i) => i.name === obj.args.before) : -1;
    if (idx !== -1) {
        nodes[node] = nodes[node].filter((i) => i.name !== obj.name);
        nodes[node].splice(idx, 0, obj);
    } else nodes[node].push(obj);
    return () => { nodes[node] = nodes[node].filter((i) => i !== obj); };
}
export function getNodes(name: UIInjectableFields) {
    return nodes[name];
}

type ShellContextBuilder = (handler: any) => Promise<Record<string, any>> | Record<string, any>;
const shellContextBuilders = new Map<string, ShellContextBuilder>();

export function registerShellContext(name: string, builder: ShellContextBuilder) {
    shellContextBuilders.set(name, builder);
    return () => shellContextBuilders.delete(name);
}

export async function buildShellContext(handler: any) {
    const context: Record<string, any> = {};
    for (const builder of shellContextBuilders.values()) Object.assign(context, await builder(handler));
    return context;
}
/** @deprecated */
export const Nav = (name, args, prefix, ...permPrivChecker) => {
    inject('Nav', name, { ...args, prefix }, ...permPrivChecker);
};
/** @deprecated */
export const AgentAdd = (name, args, icon = 'add', text = 'Create Agent') => {
    inject('AgentAdd', name, { ...args, icon, text });
};
export const BaseAdd = (name, args, icon = 'add', text = 'Create Base') => {
    inject('BaseAdd', name, { ...args, icon, text });
};
// inject('NavMainDropdown', 'desktop', { prefix: 'desktop' });
// inject('NavMainDropdown', 'workspace_main', { prefix: 'workspace' });
// inject('NavMainDropdown', 'production_main', { prefix: 'productionhub' });
// inject('NavMainDropdown', 'processing_main', { prefix: 'processinghub' });
// inject('NavMainDropdown', 'teamspace_main', { prefix: 'teamspace' });
// inject('NavMainDropdown', 'talkspace_main');


inject('Nav', 'desktop');
inject('Nav', 'desktop_settings', { displayName: 'Settings', category: 'preference' }, PRIV.USER_PRIV_USER_PROFILE);
inject('Nav', 'learn', { prefix: 'learn' });
inject('Nav', 'develop', { prefix: 'develop' });
inject('Nav', 'base_domain', { prefix: 'base' });
inject('Nav', 'agent_domain', { prefix: 'corp' });
// inject('Nav', 'edge_domain', { prefix: 'edge' });
inject('Nav', 'session_domain', { prefix: 'session' }, PERM.USER_PERM_VIEW_RECORD);
inject('Nav', 'record_main', { prefix: 'record' }, PERM.USER_PERM_VIEW_RECORD);
inject('Nav', 'discussion_main', { prefix: 'discussion' });
// inject('Nav', 'workflow_domain', { prefix: 'workflow' });


    



inject('NavDropdown', 'domain_dashboard', { prefix: 'domain' }, PERM.USER_PERM_EDIT_DOMAIN);
inject('NavDropdown', 'manage_dashboard', { prefix: 'manage' }, PRIV.USER_PRIV_EDIT_SYSTEM);
inject('NavDropdown', 'manage_setting', { displayName: 'Settings' }, PRIV.USER_PRIV_EDIT_SYSTEM);
inject('ContainerSection', 'domain_dashboard', {
    container: 'settings', page: 'domain_dashboard', launchPage: 'manage_setting',
    family: 'domain', scope: 'domain', familyDisplayName: 'Domain', familyOrder: 20,
    route: 'domain_dashboard', displayName: 'domain_dashboard',
}, PERM.USER_PERM_EDIT_DOMAIN);
inject('ContainerSection', 'domain_edit', {
    container: 'settings', page: 'domain_edit', launchPage: 'manage_setting',
    family: 'domain', scope: 'domain', route: 'domain_edit', section: 'domain_edit', displayName: 'domain_edit',
}, PERM.USER_PERM_EDIT_DOMAIN);
inject('ContainerSection', 'domain_join_applications', {
    container: 'settings', page: 'domain_join_applications', launchPage: 'manage_setting',
    family: 'domain', scope: 'domain', route: 'domain_join_applications', displayName: 'domain_join_applications',
}, PERM.USER_PERM_EDIT_DOMAIN);
inject('ContainerSection', 'domain_role', {
    container: 'settings', page: 'domain_role', launchPage: 'manage_setting',
    family: 'domain', scope: 'domain', route: 'domain_role', section: 'roles', displayName: 'domain_role',
}, PERM.USER_PERM_EDIT_DOMAIN);
inject('ContainerSection', 'domain_user', {
    container: 'settings', page: 'domain_user', launchPage: 'manage_setting',
    family: 'domain', scope: 'domain', route: 'domain_user', section: 'users', displayName: 'domain_user',
}, PERM.USER_PERM_EDIT_DOMAIN);
inject('ContainerSection', 'domain_permission', {
    container: 'settings', page: 'domain_permission', launchPage: 'manage_setting',
    family: 'domain', scope: 'domain', route: 'domain_permission', section: 'permissions', displayName: 'domain_permission',
}, PERM.USER_PERM_EDIT_DOMAIN);
inject('ContainerSection', 'domain_group', {
    container: 'settings', page: 'domain_group', launchPage: 'manage_setting',
    family: 'domain', scope: 'domain', route: 'domain_group', displayName: 'domain_group',
}, PERM.USER_PERM_EDIT_DOMAIN);
inject('ContainerSection', 'domain_profile', {
    container: 'settings', page: 'desktop_settings', launchPage: 'manage_setting',
    family: 'domain_profile', scope: 'domain', parent: 'domain',
    familyDisplayName: 'Domain Profile', familyOrder: 10,
    route: 'desktop_settings', section: 'domain_profile', params: { category: 'domain' },
    displayName: 'Domain Profile', order: 20,
}, PRIV.USER_PRIV_USER_PROFILE);
inject('ContainerSection', 'desktop', {
    container: 'settings', page: 'desktop_settings', launchPage: 'manage_setting',
    family: 'personal_desktop', scope: 'personal', parent: 'personal',
    familyDisplayName: 'Desktop', familyOrder: 10,
    familyParentDisplayName: 'Personal', familyParentOrder: 10,
    section: 'desktop', displayName: 'Desktop', order: 10,
}, PRIV.USER_PRIV_USER_PROFILE);
inject('ContainerSection', 'footer', {
    container: 'settings', page: 'desktop_settings', launchPage: 'manage_setting',
    family: 'personal_desktop', scope: 'personal', parent: 'personal',
    familyDisplayName: 'Desktop', familyOrder: 10,
    familyParentDisplayName: 'Personal', familyParentOrder: 10,
    section: 'footer', displayName: 'Dock', order: 20,
}, PRIV.USER_PRIV_USER_PROFILE);
inject('ContainerSection', 'language', {
    container: 'settings', page: 'desktop_settings', launchPage: 'manage_setting',
    family: 'personal_desktop', scope: 'personal', parent: 'personal',
    familyDisplayName: 'Desktop', familyOrder: 10,
    familyParentDisplayName: 'Personal', familyParentOrder: 10,
    section: 'language', displayName: 'Language', order: 30,
}, PRIV.USER_PRIV_USER_PROFILE);
inject('ContainerSection', 'theme', {
    container: 'settings', page: 'desktop_settings', launchPage: 'manage_setting',
    family: 'personal_desktop', scope: 'personal', parent: 'personal',
    familyDisplayName: 'Desktop', familyOrder: 10,
    familyParentDisplayName: 'Personal', familyParentOrder: 10,
    section: 'theme', displayName: 'Theme', order: 40,
}, PRIV.USER_PRIV_USER_PROFILE);
inject('ContainerSection', 'keyboard', {
    container: 'settings', page: 'desktop_settings', launchPage: 'manage_setting',
    family: 'personal_desktop', scope: 'personal', parent: 'personal',
    familyDisplayName: 'Desktop', familyOrder: 10,
    familyParentDisplayName: 'Personal', familyParentOrder: 10,
    section: 'keyboard', displayName: 'Keyboard Shortcuts', order: 50,
}, PRIV.USER_PRIV_USER_PROFILE);
inject('ContainerSection', 'about', {
    container: 'settings', page: 'desktop_settings', launchPage: 'manage_setting',
    family: 'personal_desktop', scope: 'personal', parent: 'personal',
    familyDisplayName: 'Desktop', familyOrder: 10,
    familyParentDisplayName: 'Personal', familyParentOrder: 10,
    section: 'about', displayName: 'About', order: 60,
}, PRIV.USER_PRIV_USER_PROFILE);
inject('ContainerSection', 'account', {
    container: 'settings', page: 'desktop_settings', launchPage: 'manage_setting',
    family: 'personal_account', scope: 'personal', parent: 'personal',
    familyDisplayName: 'Account', familyOrder: 20,
    familyParentDisplayName: 'Personal', familyParentOrder: 10,
    route: 'desktop_settings', section: 'account', params: { category: 'account' },
    displayName: 'Account', order: 10,
}, PRIV.USER_PRIV_USER_PROFILE);
inject('ContainerSection', 'preferences', {
    container: 'settings', page: 'desktop_settings', launchPage: 'manage_setting',
    family: 'personal_account', scope: 'personal', parent: 'personal',
    familyDisplayName: 'Account', familyOrder: 20,
    familyParentDisplayName: 'Personal', familyParentOrder: 10,
    route: 'desktop_settings', section: 'preferences', params: { category: 'preference' },
    displayName: 'Preferences', order: 20,
}, PRIV.USER_PRIV_USER_PROFILE);
inject('ContainerSection', 'security', {
    container: 'settings', page: 'desktop_security', launchPage: 'manage_setting',
    family: 'personal_account', scope: 'personal', parent: 'personal',
    familyDisplayName: 'Account', familyOrder: 20,
    familyParentDisplayName: 'Personal', familyParentOrder: 10,
    route: 'desktop_security', section: 'security', displayName: 'Security', order: 30,
}, PRIV.USER_PRIV_USER_PROFILE);
inject('ContainerSection', 'system_settings', {
    container: 'settings', page: 'manage_setting', launchPage: 'manage_setting',
    family: 'system_configuration', scope: 'system', parent: 'system',
    familyDisplayName: 'Server Configuration', familyOrder: 10,
    familyParentDisplayName: 'System', familyParentOrder: 30,
    route: 'manage_setting', section: 'system', displayName: 'Server Configuration', order: 25,
}, PRIV.USER_PRIV_EDIT_SYSTEM);
inject('ContainerSection', 'desktop_settings', { container: 'settings', page: 'desktop_settings', launchPage: 'manage_setting' }, PRIV.USER_PRIV_USER_PROFILE);
inject('ContainerSection', 'desktop_security', { container: 'settings', page: 'desktop_security', launchPage: 'manage_setting' }, PRIV.USER_PRIV_USER_PROFILE);
inject('ContainerSection', 'manage_setting', { container: 'settings', page: 'manage_setting', launchPage: 'manage_setting' }, PRIV.USER_PRIV_EDIT_SYSTEM);
inject('ContainerSection', 'user_sudo', { container: 'sudo', page: 'user_sudo' });
inject('ContainerSection', 'sudo_auth', { container: 'sudo', page: 'sudo_auth' });

global.Ejunz.ui.inject = inject;
global.Ejunz.ui.nodes = nodes as any;
global.Ejunz.ui.getNodes = getNodes;
Object.assign(global.Ejunz.ui, { Nav, registerShellContext, buildShellContext });