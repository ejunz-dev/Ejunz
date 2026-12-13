import { createHash } from 'node:crypto';
import fs from 'fs';
import path from 'path';
import esbuild from 'esbuild';
import c2k from 'koa2-connect/ts';
import { createServer, type Plugin } from 'vite';
import type { Context } from 'cordis';
import {
    Handler, HandlerCommon, NotFoundError, serializer,
} from '@ejunz/framework';

const host = globalThis as any;
const logger = {
    info: console.info.bind(console),
    debug: console.debug.bind(console),
    error: console.error.bind(console),
    success: console.info.bind(console),
};
const sha1 = (content: string) => createHash('sha1').update(content).digest('hex');
const size = (value: number) => {
    if (value < 1024) return `${value} B`;
    const units = ['KB', 'MB', 'GB'];
    let amount = value / 1024;
    let unit = units.shift()!;
    while (amount >= 1024 && units.length) {
        amount /= 1024;
        unit = units.shift()!;
    }
    return `${amount.toFixed(1)} ${unit}`;
};

const PENDING_HTML = `<html>
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Ejunz</title>
    <meta http-equiv="refresh" content="3">
</head>
<body>
    <p>Ejunz UI is building, please wait and refresh...</p>
</body>
</html>`;

const INJECT_MARKER = '<!-- __EJUNZ_INJECTION__DO_NOT_REMOVE_THIS__ -->';
const buildInject = (data: string) => `<script id="__EJUNZ_INJECTION__" type="application/json">${data}</script>`;

function getAddonEntries(): Record<string, string> {
    const entries: Record<string, string> = {};
    for (const [name, addon] of Object.entries(host.addons)) {
        const uiEntry = ['ui/index.ts', 'ui/index.tsx', 'ui/index.js', 'ui/index.jsx']
            .map((f) => path.resolve(addon as string, f))
            .find((f) => fs.existsSync(f));
        if (uiEntry) {
            logger.info('UI entry for addon %s: %s', name, uiEntry);
            entries[name] = uiEntry;
        }
    }
    return entries;
}

function ejunzPlugins(): Plugin {
    const virtualModuleId = 'virtual:ejunz-plugins';
    const resolvedVirtualModuleId = `\0${virtualModuleId}`;

    return {
        name: 'ejunz-plugins',
        resolveId(id) {
            if (id === virtualModuleId) {
                return resolvedVirtualModuleId;
            }
            return undefined;
        },
        load(id) {
            if (id === resolvedVirtualModuleId) {
                const entries = getAddonEntries();
                if (!Object.keys(entries).length) return 'export default [];';
                const imports = Object.entries(entries).map(([_, e], i) => `import * as plugin${i} from '${e}';`).join('\n');
                const exports = `export default [${Object.entries(entries).map(([addon, _], i) => {
                    return `{ name: '${addon}', ...plugin${i} }`;
                }).join(', ')}];`;
                return `${imports}\n${exports}`;
            }
            return undefined;
        },
    };
}

const federationPlugin: esbuild.Plugin = {
    name: 'federation',
    setup(b) {
        const mappings: Record<string, string> = {
            react: 'React',
            'react-dom': 'ReactDOMCore',
            'react-dom/client': 'ReactDOM',
            'react/jsx-runtime': 'jsxRuntime',
        };

        b.onResolve({ filter: /^@ejunz\/ui-next/ }, () => ({
            path: 'ui-next',
            namespace: 'ejunz-federation',
        }));
        for (const mod of Object.keys(mappings)) {
            b.onResolve({ filter: new RegExp(`^${mod.replaceAll('\\', '\\\\').replaceAll('/', '\\/')}$`) }, () => ({
                path: mod,
                namespace: 'ejunz-federation',
            }));
        }
        b.onLoad({ filter: /.*/, namespace: 'ejunz-federation' }, (args) => {
            if (args.path === 'ui-next') {
                return { contents: 'module.exports = window.__ejunzExports;', loader: 'js' };
            }
            const key = mappings[args.path];
            return { contents: `module.exports = window.__ejunzExports['${key}'];`, loader: 'js' };
        });
    },
};

const vfs: Record<string, string> = {};
const hashes: Record<string, string> = {};

const applyCss = (css: string) => `
(() => {
  const style = document.createElement('style');
  style.textContent = ${JSON.stringify(css)};
  document.head.appendChild(style);
})();
`;

function addFile(name: string, content: string) {
    vfs[name] = content;
    hashes[name] = sha1(content).substring(0, 8);
}

function buildLocaleList() {
    const localeList: Record<string, { name: string, flag: string }> = {};
    for (const lang in host.Ejunz.locales) {
        const locale = host.Ejunz.locales[lang];
        if (!/^[a-zA-Z_]+$/.test(lang) || !locale.__interface || !locale.__id) continue;
        localeList[locale.__id] = { name: locale.__langname, flag: locale.__flag || '' };
    }
    if (!Object.keys(localeList).length) {
        Object.assign(localeList, { zh: { name: '简体中文', flag: '' }, zh_TW: { name: '繁體中文', flag: '' }, en: { name: 'English', flag: '' }, ko: { name: '한국어', flag: '' } });
    }
    return localeList;
}

async function buildI18n() {
    let loadedInterfaceLocale = false;
    for (const lang in host.Ejunz.locales) {
        if (!/^[a-zA-Z_]+$/.test(lang)) continue;
        if (!host.Ejunz.locales[lang].__interface) continue;
        addFile(`lang-${lang}.js`, `window.EjunzLocale=${JSON.stringify(host.Ejunz.locales[lang][Symbol.for('iterate')])};`);
        loadedInterfaceLocale = true;
    }
    if (!loadedInterfaceLocale) {
        for (const lang of ['zh', 'zh_TW', 'en', 'ko']) addFile(`lang-${lang}.js`, 'window.EjunzLocale={};');
    }
    addFile('locale-list.js', `window.EjunzLocaleList=${JSON.stringify(buildLocaleList())};`);
}

async function buildCodeLangs() {
    const langs = (globalThis as typeof globalThis & { Ejunz?: { langs?: unknown[] } }).Ejunz?.langs || [];
    addFile('code-langs.js', `window.EjunzCodeLangs=${JSON.stringify(langs)};`);
}

async function buildVersions() {
    const versions: Record<string, string> = { ...host.Ejunz.version };
    try {
        const { simpleGit } = require('simple-git') as typeof import('simple-git');
        const fetchAddonVersion = async (name: string, addonPath: string) => {
            try {
                const git = simpleGit(addonPath);
                const [log, status] = await Promise.all([git.log(), git.status()]);
                if (log.all.length > 0) {
                    let hash = log.all[0].hash.substring(0, 7);
                    if (!status.isClean()) hash += '-dirty';
                    versions[name] = versions[name] ? `${versions[name]}-${hash}` : hash;
                }
            } catch (e) {
                logger.debug('Could not get git hash for addon %s: %o', name, e);
            }
        };
        await Promise.all(
            Object.entries(host.addons)
                .filter(([name]) => name !== 'ejun') // already handled in loader.ts
                .map(([name, addonPath]) => fetchAddonVersion(name, addonPath as string)),
        );
    } catch (e) {
        logger.debug('simple-git not available: %o', e);
    }
    addFile('versions.js', `window.EjunzVersions=${JSON.stringify(versions)};`);
}

class UiNextConstantHandler extends Handler {
    noCheckPermView = true;

    async all() {
        const name = String(this.request.params.name || '');
        if (!(name in vfs)) throw new NotFoundError(name);
        this.response.type = 'application/javascript';
        this.response.body = vfs[name];
        this.response.addHeader('ETag', hashes[name]);
        this.response.addHeader('Cache-Control', 'public, max-age=86400');
    }
}

export async function buildPlugins() {
    const start = Date.now();
    let totalSize = 0;
    const entries = getAddonEntries();

    const newPluginFiles = new Set<string>();
    const emit = (name: string, content: string) => {
        addFile(name, content);
        newPluginFiles.add(name);
    };
    const purge = () => {
        for (const key of Object.keys(vfs)) {
            if (!newPluginFiles.has(key)) {
                delete vfs[key];
                delete hashes[key];
            }
        }
    };

    if (!Object.keys(entries).length) {
        emit('plugins.js', 'window.__ejunzPlugins = [];');
        purge();
        logger.info('No plugins to build');
        return;
    }

    try {
        const result = await esbuild.build({
            stdin: {
                contents: [
                    ...Object.entries(entries).map(([_, e], i) => `import * as plugin${i} from '${e}';`),
                    `window.__ejunzPlugins = [${Object.entries(entries).map(([n], i) => `{ name: '${n}', ...plugin${i} }`).join(', ')}];`,
                ].join('\n'),
                sourcefile: 'plugins.ts',
                resolveDir: process.cwd(),
                loader: 'ts',
            },
            bundle: true,
            format: 'esm',
            splitting: true,
            outdir: 'plugins-dist',
            entryNames: 'plugins',
            chunkNames: 'chunk-[hash]',
            assetNames: 'asset-[hash]',
            metafile: true,
            write: false,
            tsconfigRaw: { compilerOptions: { jsx: 'react-jsx' } },
            target: ['chrome90'],
            plugins: [federationPlugin],
            minify: true,
            jsx: 'automatic',
            jsxImportSource: 'react',
            loader: {
                '.ttf': 'file',
                '.woff': 'file',
                '.woff2': 'file',
            },
        });
        if (result.errors.length) logger.error('Plugin build errors: %o', result.errors);

        const cssText = new Map<string, string>();
        for (const f of result.outputFiles) {
            if (f.path.endsWith('.css')) cssText.set(f.path, f.text);
        }

        const cssForJs = new Map<string, string>();
        const claimed = new Set<string>();
        for (const [rel, meta] of Object.entries(result.metafile.outputs)) {
            if (!meta.cssBundle) continue;
            const css = path.resolve(meta.cssBundle);
            cssForJs.set(path.resolve(rel), css);
            claimed.add(css);
        }

        let unclaimedCss = '';
        for (const [abs, text] of cssText) {
            if (!claimed.has(abs)) unclaimedCss += text;
        }

        for (const f of result.outputFiles) {
            if (f.path.endsWith('.css')) continue;

            const name = path.basename(f.path);
            let content = f.text;

            const css = cssText.get(cssForJs.get(f.path) ?? '');
            if (css) content = applyCss(css) + content;
            if (name === 'plugins.js' && unclaimedCss) content = applyCss(unclaimedCss) + content;

            totalSize += content.length;
            emit(name, content);
        }

        purge();
        logger.success('Plugins built in %dms (%d entries, %s)', Date.now() - start, Object.keys(entries).length, size(totalSize));
    } catch (e) {
        logger.error('Plugin build failed: %o', e);
    }
}

const HASH_FALLBACK = '00000000';

const getViewLang = (handler: HandlerCommon) => handler.user?.viewLang || handler.session?.viewLang || 'zh';

const injectedScripts = (resolve: (name: string) => string, viewLang: string) => [
    'code-langs.js',
    'locale-list.js',
    `lang-${viewLang}.js`,
    'versions.js',
].map((name) => `<script src="${resolve(name)}"></script>`);

function iconSource(value: unknown): { src: string } | { text: string } | undefined {
    if (!value || typeof value !== 'object') return undefined;
    const icon = value as { src?: unknown; text?: unknown };
    if (typeof icon.src === 'string' && icon.src.trim()) return { src: icon.src.trim() };
    if (typeof icon.text === 'string' && icon.text.trim()) return { text: icon.text.trim() };
    return undefined;
}

function buildRegisteredItems(nodes: any[], handler: any) {
    return nodes.filter((item: any) => item.checker(handler)).map((item: any) => {
        const rawArgs = typeof item.args === 'function' ? item.args(handler) : item.args || {};
        const args = Object.fromEntries(Object.entries(rawArgs).filter(([key, value]) => key !== 'href' && key !== 'prefix' && key !== 'displayName' && key !== 'icon' && ['string', 'number', 'boolean'].includes(typeof value)));
        const icon = iconSource(item.icon ?? rawArgs.icon);
        return {
            name: String(item.name),
            ...((item.displayName || rawArgs.displayName) ? { displayName: String(item.displayName || rawArgs.displayName) } : {}),
            args,
            ...(rawArgs.href ? { href: String(rawArgs.href) } : {}),
            ...(rawArgs.prefix ? { prefix: String(rawArgs.prefix) } : {}),
            ...(icon ? { icon } : {}),
        };
    });
}

function buildApps(handler: any) {
    return buildRegisteredItems(host.Ejunz?.ui?.getNodes?.('Apps') || [], handler);
}

function buildNavItems(handler: any) {
    return buildRegisteredItems(host.Ejunz?.ui?.getNodes?.('Nav') || [], handler);
}

function buildNavDropdown(handler: any) {
    const nodes = host.Ejunz?.ui?.getNodes?.('NavDropdown') || [];
    const badge = handler.UiContext?.navDropdown?.badge ?? null;
    const items = nodes.filter((item: any) => item.checker(handler)).map((item: any) => {
        const rawArgs = typeof item.args === 'function' ? item.args(handler) : item.args || {};
        const args = Object.fromEntries(Object.entries(rawArgs).filter(([key, value]) => key !== 'prefix' && key !== 'displayName' && ['string', 'number', 'boolean'].includes(typeof value)));
        return {
            name: String(item.name),
            ...((item.displayName || rawArgs.displayName) ? { displayName: String(item.displayName || rawArgs.displayName) } : {}),
            args,
        };
    });
    return { badge, items };
}

function buildSettingsNavigation(handler: any) {
    const nodes = host.Ejunz?.ui?.getNodes?.('ContainerSection') || [];
    const entries = nodes
        .filter((item: any) => typeof item.checker !== 'function' || item.checker(handler))
        .map((item: any) => ({ item, args: typeof item.args === 'function' ? item.args(handler) : item.args || {} }))
        .filter(({ args }: { args: any }) => args.container === 'settings'
            && typeof args.family === 'string'
            && args.family
            && ['personal', 'domain', 'system'].includes(args.scope));
    const systemRows = host.Ejunz?.model?.setting?.SYSTEM_SETTINGS || [];
    const settingsSystemFamilies = [...new Set(systemRows
        .filter((row: any) => !((row.flag || 0) & 1) && row.family !== 'setting_storage')
        .map((row: any) => String(row.family)))];
    const familiesByName = new Map<string, Record<string, any>>();
    for (const { args } of entries) {
        if (typeof args.family !== 'string' || !args.family) continue;
        const family = args.family;
        const scope = args.scope as 'personal' | 'domain' | 'system';
        const existing = familiesByName.get(family);
        const familyIcon = iconSource(args.familyIcon) || existing?.icon;
        const parentIcon = iconSource(args.familyParentIcon);
        familiesByName.set(family, {
            name: family,
            scope,
            ...(typeof args.parent === 'string' ? { parent: args.parent } : {}),
            displayName: String(args.familyDisplayName || existing?.displayName || family),
            ...(familyIcon ? { icon: familyIcon } : {}),
            order: typeof args.familyOrder === 'number' ? args.familyOrder : existing?.order,
        });
        if (typeof args.parent === 'string' && !familiesByName.has(args.parent)) {
            familiesByName.set(args.parent, {
                name: args.parent,
                scope,
                displayName: String(args.familyParentDisplayName || args.parent),
                ...(parentIcon ? { icon: parentIcon } : {}),
                order: typeof args.familyParentOrder === 'number' ? args.familyParentOrder : undefined,
            });
        }
    }
    const families = [...familiesByName.values()];
    const items = entries.map(({ item, args }) => {
        const name = String(item.name);
        const icon = iconSource(args.icon);
        const params = args.params && typeof args.params === 'object' && !Array.isArray(args.params)
            ? Object.fromEntries(Object.entries(args.params).filter(([, value]) => typeof value === 'string'))
            : undefined;
        return {
            name,
            family: String(args.family),
            ...(typeof args.route === 'string' ? { route: args.route } : {}),
            ...(typeof args.section === 'string' ? { section: args.section } : {}),
            ...(typeof args.page === 'string' ? { page: args.page } : {}),
            ...(params && Object.keys(params).length ? { params } : {}),
            displayName: String(item.displayName || args.displayName || name),
            ...(typeof args.description === 'string' ? { description: args.description } : {}),
            ...(icon ? { icon } : {}),
            order: typeof args.order === 'number' ? args.order : undefined,
        };
    });
    return { settingsFamilies: families, settingsItems: items, settingsSystemFamilies };
}

function buildContainerRoutes(handler: any) {
    const nodes = host.Ejunz?.ui?.getNodes?.('ContainerSection') || [];
    return nodes
        .filter((item: any) => typeof item.checker !== 'function' || item.checker(handler))
        .map((item: any) => {
            const args = typeof item.args === 'function' ? item.args(handler) : item.args || {};
            const params = args.params && typeof args.params === 'object' && !Array.isArray(args.params)
                ? Object.fromEntries(Object.entries(args.params).filter(([, value]) => typeof value === 'string'))
                : undefined;
            return {
                name: String(item.name),
                container: String(args.container || ''),
                page: String(args.page || item.name),
                ...(typeof args.launchPage === 'string' ? { launchPage: args.launchPage } : {}),
                ...(params && Object.keys(params).length ? { params } : {}),
            };
        })
        .filter((item: any) => item.container && item.page);
}

async function buildShellContext(handler: any) {
    try {
        return await host.Ejunz?.ui?.buildShellContext?.(handler) || {};
    } catch (error) {
        logger.error('Failed to build desktop shell context: %s', error instanceof Error ? error.message : String(error));
        return {};
    }
}

function shellStore() {
    try {
        const system = host.Ejunz?.model?.system as { get?: (key: string) => unknown } | undefined;
        if (!system?.get) return { desktopPrefs: null, dockPins: null };
        return {
            desktopPrefs: system.get('desktop.prefs') ?? null,
            dockPins: system.get('dock.pins') ?? null,
        };
    } catch (error) {
        console.error(error);
        return { desktopPrefs: null };
    }
}

function buildGroupspaceItems(handler: any) {
    const nodes = host.Ejunz?.ui?.getNodes?.('Groupspace') || [];
    return nodes.filter((item: any) => item.checker(handler)).map((item: any) => ({
        name: String(item.name),
    }));
}

export async function apply(ctx: Context) {
    if (process.env.EJUNZ_CLI) return;

    ctx.Route('ui_next_constants', '/plugins/:version/:name', UiNextConstantHandler);

    if (process.env.DEV) {
        ctx.on('app/started', async () => {
            await buildI18n();
            await buildCodeLangs();
            await buildVersions();
        });
        ctx.on('app/i18n/update', buildI18n);
        ctx.on('system/setting-loaded', buildCodeLangs);
        ctx.on('system/setting', buildCodeLangs);

        const vite = await createServer({
            root: __dirname,
            clearScreen: false,
            server: {
                middlewareMode: true,
                hmr: {
                    port: 3010,
                },
                headers: {
                    'Cross-Origin-Opener-Policy': 'same-origin',
                    'Cross-Origin-Embedder-Policy': 'require-corp',
                },
            },
            resolve: {
                dedupe: ['react', 'react-dom'],
            },
            appType: 'custom',
            plugins: [ejunzPlugins()],
        });
        const middleware = c2k(vite.middlewares);
        const capture = ['/@vite/', '/src/', '/pub/', '/node_modules/', '/@react-refresh', '/@fs', '/@id/'];
        for (const route of capture) {
            ctx.server.addCaptureRoute(route, middleware);
        }
        const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf-8');
        ctx.server.registerRenderer('next', {
            name: 'next',
            accept: [],
            output: 'html',
            asFallback: true,
            priority: 100,
            async render(_name, args, context) {
                const serialized = JSON.stringify({
                    EJUNZ_INJECTED: true,
                    name: context.handler.context._matchedRouteName,
                    template: context.handler.response.template || '',
                    args: {
                        UserContext: context.UserContext,
                        UiContext: {
                            ...context.handler.UiContext,
                            navItems: buildNavItems(context.handler),
                            apps: buildApps(context.handler),
                            navDropdown: buildNavDropdown(context.handler),
                            groupspaceItems: buildGroupspaceItems(context.handler),
                            localeList: buildLocaleList(),
                            ...buildSettingsNavigation(context.handler),
                            containerRoutes: buildContainerRoutes(context.handler),
                            ...await buildShellContext(context.handler),
                            ...shellStore(),
                        },
                        ...args,
                    },
                    url: context.handler.context.req.url!,
                    route_map: ctx.server.routeMap,
                    endpoint: undefined,
                }, serializer(false, context.handler));
                const ts = Date.now();
                const devAssetUrl = (name: string) => `/plugins/0/${name}?_=${ts}`;
                const injectHtml = [
                    buildInject(serialized),
                    ...injectedScripts(devAssetUrl, getViewLang(context.handler)),
                ].join('\n');
                const htmlToRender = html.replace(INJECT_MARKER, injectHtml);
                return await vite.transformIndexHtml(context.handler.context.req.url!, htmlToRender);
            },
        });

        // eslint-disable-next-line consistent-return
        return async () => {
            await vite.close().catch((e) => console.error(e));
        };
    } else {
        const build = async () => {
            await buildPlugins();
            await buildI18n();
            await buildCodeLangs();
            await buildVersions();
        };
        ctx.on('app/started', build);

        ctx.server.registerRenderer('next', {
            name: 'next',
            accept: [],
            output: 'html',
            asFallback: true,
            priority: 100,
            async render(_name, args, context) {
                const indexHtml = path.join(__dirname, 'public', 'index.html');
                if (!fs.existsSync(indexHtml)) return PENDING_HTML;
                const html = fs.readFileSync(indexHtml, 'utf-8');
                const serialized = JSON.stringify({
                    EJUNZ_INJECTED: true,
                    name: context.handler.context._matchedRouteName,
                    template: context.handler.response.template || '',
                    args: {
                        UserContext: context.UserContext,
                        UiContext: {
                            ...context.handler.UiContext,
                            navItems: buildNavItems(context.handler),
                            apps: buildApps(context.handler),
                            navDropdown: buildNavDropdown(context.handler),
                            groupspaceItems: buildGroupspaceItems(context.handler),
                            localeList: buildLocaleList(),
                            ...buildSettingsNavigation(context.handler),
                            containerRoutes: buildContainerRoutes(context.handler),
                            ...await buildShellContext(context.handler),
                            ...shellStore(),
                        },
                        ...args,
                    },
                    url: context.handler.context.req.url!,
                    route_map: ctx.server.routeMap,
                    endpoint: undefined,
                    plugins_url: `/plugins/${hashes['plugins.js'] || HASH_FALLBACK}/plugins.js`,
                }, serializer(false, context.handler));
                const prodAssetUrl = (name: string) => `/plugins/${hashes[name] || HASH_FALLBACK}/${name}`;
                const injectHtml = [
                    buildInject(serialized),
                    ...injectedScripts(prodAssetUrl, getViewLang(context.handler)),
                ].join('\n');
                return html.replace(INJECT_MARKER, injectHtml);
            },
        });
        const debouncedBuild = ctx.debounce(build, 2000);
        const triggerHotUpdate = (filePath?: string) => {
            if (filePath && !filePath.includes('/ui/')) return;
            debouncedBuild();
        };
        ctx.on('app/watch/change', triggerHotUpdate);
        ctx.on('app/watch/unlink', triggerHotUpdate);
        ctx.on('system/setting-loaded', buildCodeLangs);
        ctx.on('system/setting', debouncedBuild);
        ctx.on('app/i18n/update', debouncedBuild);
    }
}
