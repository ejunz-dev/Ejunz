import path from 'path';
import { generateRegistrationOptions, verifyRegistrationResponse } from '@simplewebauthn/server';
import { isoBase64URL, isoUint8Array } from '@simplewebauthn/server/helpers';
import yaml from 'js-yaml';
import { pick } from 'lodash';
import { Binary, ObjectId } from 'mongodb';
import { UAParser } from 'ua-parser-js';
import { Context } from '../context';
import {
    AuthOperationError, BadRequestError, BlacklistedError, DomainAlreadyExistsError, InvalidTokenError,
    NotFoundError, PermissionError, UserAlreadyExistError,
    UserNotFoundError, ValidationError, VerifyPasswordError,
} from '../error';
import { DomainDoc, Setting } from '../interface';
import avatar, { validate } from '../lib/avatar';
import { registerShellContext } from '../lib/ui';
import * as mail from '../lib/mail';
import { verifyTFA } from '../lib/verifyTFA';
import BlackListModel from '../model/blacklist';
import { PERM, PRIV } from '../model/builtin';
import * as discussion from '../model/discussion';
import domain from '../model/domain';
import message from '../model/message';
import { BaseModel } from '../model/base';
import WorkflowModel from '../model/workflow';
import EdgeModel from '../../../../plugins/edge/model/edge';
import ToolModel from '../../../../plugins/edge/model/tool';
import ClientModel from '../../../../plugins/edge/model/client';
import * as setting from '../model/setting';
import storage from '../model/storage';
import system from '../model/system';
import token from '../model/token';
import user from '../model/user';
import {
    Handler, param, query, requireSudo, Types,
} from '../service/server';
import { getLearnDailyGoal } from '../model/learn';
import learn from '../model/learn';
import moment from 'moment-timezone';
import { camelCase, md5 } from '../utils';
import {
    aggregateConsumptionByUser,
    aggregateContributionByUser,
    computeRatingMap,
    computeStatScore,
    getTodayUserDomainConsumption,
    getTodayUserDomainContribution,
} from '../model/rating';
import RatingModel from '../model/rating';

export class DesktopHandler extends Handler {
    uids = new Set<number>();

    collectUser(uids: number[]) {
        for (const uid of uids) this.uids.add(uid);
    }

    async getDiscussion(domainId: string, limit = 20) {
        if (!this.user.hasPerm(PERM.USER_PERM_VIEW_DISCUSSION)) return [[], {}];
        const ddocs = await discussion.getMulti(domainId).limit(limit).toArray();
        const vndict = await discussion.getListVnodes(domainId, ddocs, this.user.hasPerm(PERM.USER_PERM_VIEW_PROBLEM_HIDDEN), this.user.group);
        this.collectUser(ddocs.map((ddoc) => ddoc.owner));
        return [ddocs, vndict];
    }

    getDiscussionNodes(domainId: string) {
        return discussion.getNodes(domainId);
    }

    async getBase(domainId: string, limit = 10) {
        const limitNum = typeof limit === 'number' ? limit : 10;
        const bases = await BaseModel.getRecentUpdated(domainId, limitNum);
        this.collectUser(bases.map((b) => b.owner));
        return bases.map((b) => ({
            ...b,
            docId: b.docId != null ? String(b.docId) : b.docId,
        }));
    }

    async getCheckin(domainId: string) {
        if (this.user._id === 0) {
            return { needLogin: true, domainId };
        }
        const rawDudoc = await this.ctx.db.db.collection('domain.user').findOne({ domainId, uid: this.user._id });
        if ((!rawDudoc || !rawDudoc.join) && !(this.user.priv & PRIV.USER_PRIV_VIEW_ALL_DOMAIN)) {
            return { needJoinDomain: true, domainId };
        }
        const dudoc = await domain.getDomainUser(domainId, { _id: this.user._id, priv: this.user.priv });
        const learnDates: string[] = Array.isArray((dudoc as any)?.learnActivityDates)
            ? (dudoc as any).learnActivityDates.map((x: unknown) => String(x))
            : [];

        const learnSet = new Set(learnDates);

        const todayKey = moment.utc().format('YYYY-MM-DD');
        const learnDailyGoal = getLearnDailyGoal(dudoc as any);

        const consumption = await getTodayUserDomainConsumption(this.ctx.db.db, domainId, this.user._id, todayKey);
        const learnTodayCompleted = consumption.cards;

        const modeDone = (goal: number, completed: number) => (goal > 0 ? completed >= goal : completed > 0);
        const modeRemaining = (goal: number, completed: number) => {
            if (goal > 0) return Math.max(0, goal - completed);
            return completed > 0 ? 0 : 1;
        };

        return {
            userUname: this.user.uname,
            learnDays: learnSet.size,
            learnUrl: `/d/${domainId}/learn`,
            learnTodayDone: modeDone(learnDailyGoal, learnTodayCompleted),
            learnTodayRemaining: modeRemaining(learnDailyGoal, learnTodayCompleted),
        };
    }

    /** Today's contribution (content) vs consumption (learn) in this domain, by node/card/problem. */
    async getTodayDomainStats(domainId: string) {
        if (this.user._id === 0) {
            return { needLogin: true, domainId };
        }
        const rawDudoc = await this.ctx.db.db.collection('domain.user').findOne({ domainId, uid: this.user._id });
        if ((!rawDudoc || !rawDudoc.join) && !(this.user.priv & PRIV.USER_PRIV_VIEW_ALL_DOMAIN)) {
            return { needJoinDomain: true, domainId };
        }
        const todayKey = moment.utc().format('YYYY-MM-DD');
        const [contribution, consumption] = await Promise.all([
            getTodayUserDomainContribution(domainId, this.user._id, todayKey),
            getTodayUserDomainConsumption(this.ctx.db.db, domainId, this.user._id, todayKey),
        ]);
        return {
            userUname: this.user.uname,
            date: todayKey,
            contribution,
            consumption,
        };
    }

    async getContributionRanking(domainId: string, limit = 15) {
        const limitNum = Math.min(100, Math.max(1, typeof limit === 'number' ? limit : 15));
        const cached = await RatingModel.getTop(domainId, 'contribution', limitNum);
        if (cached) {
            this.collectUser(cached.rows.map((r) => r.uid));
            return { rows: cached.rows };
        }
        const rows = await aggregateContributionByUser(domainId);
        const ratingMap = computeRatingMap(rows);
        const enriched = rows.map((r) => ({
            ...r,
            rating: ratingMap.get(r.uid) ?? 1,
        }));
        enriched.sort((a, b) => computeStatScore(b) - computeStatScore(a));
        const top = enriched.slice(0, limitNum).map((r, i) => ({ ...r, rank: i + 1 }));
        this.collectUser(top.map((r) => r.uid));
        return { rows: top };
    }

    async getConsumptionRanking(domainId: string, limit = 15) {
        const limitNum = Math.min(100, Math.max(1, typeof limit === 'number' ? limit : 15));
        const cached = await RatingModel.getTop(domainId, 'consumption', limitNum);
        if (cached) {
            this.collectUser(cached.rows.map((r) => r.uid));
            return { rows: cached.rows };
        }
        const rows = await aggregateConsumptionByUser(this.ctx.db.db, domainId);
        const ratingMap = computeRatingMap(rows);
        const enriched = rows.map((r) => ({
            ...r,
            rating: ratingMap.get(r.uid) ?? 1,
        }));
        enriched.sort((a, b) => computeStatScore(b) - computeStatScore(a));
        const top = enriched.slice(0, limitNum).map((r, i) => ({ ...r, rank: i + 1 }));
        this.collectUser(top.map((r) => r.uid));
        return { rows: top };
    }

    async getDesktopData(domainId: string) {
        const desktopConfig = this.ctx.setting.get('ejun.desktop');
        const info = yaml.load(desktopConfig) as any;
        const desktopColumns = [];
        for (const column of info) {
            const tasks = [];
            for (const name in column) {
                if (name === 'width') continue;
                const func = `get${camelCase(name).replace(/^[a-z]/, (i) => i.toUpperCase())}`;
                if (!this[func]) tasks.push([name, column[name]]);
                else {
                    tasks.push(
                        this[func](domainId, column[name])
                            .then((res) => [name, res])
                            .catch((err) => ['error', err.message]),
                    );
                }
            }
            desktopColumns.push({
                width: column.width,
                // eslint-disable-next-line no-await-in-loop
                sections: await Promise.all(tasks),
            });
        }
        const udict = await user.getList(domainId, Array.from(this.uids));
        return { desktopColumns, udict, domain: this.domain };
    }

    async get({ domainId }) {
        const data = await this.getDesktopData(domainId);
        this.UiContext.desktopColumns = data.desktopColumns;
        this.response.template = 'main.html';
        this.response.body = data;
    }
}

export async function buildDesktopShellContext(handler: any) {
    const ui = handler.UiContext || {};
    const domainId = String(handler.args?.domainId || ui.domainId || 'system');
    let data: { desktopColumns: any[]; udict: any; domain: any };
    if (Object.prototype.hasOwnProperty.call(ui, 'desktopColumns')) {
        const body = handler.response?.body || {};
        data = {
            desktopColumns: ui.desktopColumns,
            udict: body.udict || {},
            domain: body.domain || handler.domain || ui.domain,
        };
    } else {
        const builder = Object.assign(Object.create(DesktopHandler.prototype), handler) as DesktopHandler;
        builder.uids = new Set<number>();
        data = await builder.getDesktopData(domainId);
    }
    const dudoc = handler.user?._id > 0
        ? await domain.getDomainUser(domainId, { _id: handler.user._id, priv: handler.user.priv }) as Record<string, any>
        : {};
    return {
        desktopShellLoaded: true,
        desktopColumns: data.desktopColumns,
        desktopUdict: data.udict,
        desktopDomain: data.domain,
        footerPins: { pins: Array.isArray(dudoc.desktopDockPins) ? dudoc.desktopDockPins : null },
    };
}

class DesktopSettingsApiHandler extends Handler {
    async post(args: { key?: unknown; value?: unknown }) {
        this.checkPriv(PRIV.USER_PRIV_USER_PROFILE);
        const key = String(args.key || '');
        const value = args.value;
        if (key === 'desktop.prefs') {
            if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ValidationError(key);
            const prefs = value as Record<string, any>;
            const wallpaper = prefs.wallpaper;
            if (!wallpaper || typeof wallpaper !== 'object' || !['random', 'default', 'preset', 'photo'].includes(wallpaper.kind)) throw new ValidationError(key);
            if (typeof prefs.dim !== 'number' || !Number.isFinite(prefs.dim) || prefs.dim < 0 || prefs.dim > 0.7 || typeof prefs.blur !== 'boolean') throw new ValidationError(key);
            await system.set(key, value);
        } else if (key === 'footer.pins') {
            if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ValidationError(key);
            const prefs = value as { pins?: unknown; domainId?: unknown };
            const pins = prefs.pins;
            const domainId = typeof prefs.domainId === 'string' ? prefs.domainId : String(this.args.domainId || 'system');
            if (!domainId || domainId.length > 100) throw new ValidationError('domainId');
            if (pins !== null && (!Array.isArray(pins) || pins.length > 200 || pins.some((item) => typeof item !== 'string'))) throw new ValidationError(key);
            if (domainId !== 'system') {
                if (!await domain.get(domainId)) throw new ValidationError('domainId');
                const dudoc = await domain.getDomainUser(domainId, { _id: this.user._id, priv: this.user.priv }) as { join?: boolean };
                if (!dudoc.join && !this.user.hasPriv(PRIV.USER_PRIV_VIEW_ALL_DOMAIN)) throw new PermissionError();
            }
            await domain.setUserInDomain(domainId, this.user._id, { desktopDockPins: pins });
        } else {
            throw new ValidationError(key);
        }
        this.response.body = { ok: true };
    }
}

class DesktopSecurityHandler extends Handler {
    @requireSudo
    async get() {
        // TODO(iceboy): pagination? or limit session count for uid?
        const sessions = await token.getSessionListByUid(this.user._id);
        for (const session of sessions) {
            session.isCurrent = session._id === this.session._id;
            session._id = md5(session._id);
            const ua = session.updateUa || session.createUa;
            if (ua) session.updateUaInfo = UAParser(ua);
            session.updateGeoip = this.ctx.geoip?.lookup?.(
                session.updateIp || session.createIp,
                this.translate('geoip_locale'),
            );
        }
        const relations = await this.ctx.oauth.list(this.user._id);
        this.response.template = 'desktop_security.html';
        this.response.body = {
            sudoUid: this.session.sudoUid || null,
            sessions,
            authenticators: this.user._authenticators.map((c) => pick(c, [
                'credentialID', 'name', 'credentialType', 'credentialDeviceType',
                'authenticatorAttachment', 'regat', 'fmt',
            ])),
            geoipProvider: this.ctx.geoip?.provider,
            relations,
        };
    }

    @requireSudo
    @param('current', Types.String)
    @param('password', Types.Password)
    @param('verifyPassword', Types.Password)
    async postChangePassword(domainId: string, current: string, password: string, verify: string) {
        if (password !== verify) throw new VerifyPasswordError();
        if (this.session.sudoUid) {
            const udoc = await user.getById(domainId, this.session.sudoUid);
            if (!udoc) throw new UserNotFoundError(this.session.sudoUid);
            await udoc.checkPassword(current);
        } else await this.user.checkPassword(current);
        await user.setPassword(this.user._id, password);
        await token.delByUid(this.user._id);
        this.response.redirect = this.url('user_login');
    }

    @requireSudo
    @param('password', Types.Password)
    @param('mail', Types.Email)
    async postChangeMail(domainId: string, current: string, email: string) {
        const mailDomain = email.split('@')[1];
        if (await BlackListModel.get(`mail::${mailDomain}`)) throw new BlacklistedError(mailDomain);
        if (this.session.sudoUid) {
            const udoc = await user.getById(domainId, this.session.sudoUid);
            if (!udoc) throw new UserNotFoundError(this.session.sudoUid);
            await udoc.checkPassword(current);
        } else await this.user.checkPassword(current);
        const udoc = await user.getByEmail(domainId, email);
        if (udoc) throw new UserAlreadyExistError(email);
        await this.limitRate('send_mail', 3600, 30);
        const [code] = await token.add(
            token.TYPE_CHANGEMAIL,
            system.get('session.unsaved_expire_seconds'),
            { uid: this.user._id, email },
        );
        const prefix = (this.domain.host || [])[0] || system.get('server.url');
        const m = await this.renderHTML('user_changemail_mail.html', {
            path: `/desktop/changeMail/${code}`,
            uname: this.user.uname,
            url_prefix: prefix.endsWith('/') ? prefix.slice(0, -1) : prefix,
        });
        await mail.sendMail(email, 'Change Email', 'user_changemail_mail', m.toString());
        this.response.template = 'user_changemail_mail_sent.html';
    }

    @param('platform', Types.String)
    async postLinkAccount({ }, platform: string) {
        if (!this.ctx.oauth.providers[platform]) throw new ValidationError('platform');
        this.session.oauthBind = platform;
        await this.ctx.oauth.providers[platform].get.call(this);
    }

    @param('platform', Types.String)
    async postUnlinkAccount({ }, platform: string) {
        if (!this.ctx.oauth.providers[platform]) throw new ValidationError('platform');
        await this.ctx.oauth.unbind(platform, this.user._id);
        this.back();
    }

    @param('tokenDigest', Types.String)
    async postDeleteToken({ }, tokenDigest: string) {
        const sessions = await token.getSessionListByUid(this.user._id);
        for (const session of sessions) {
            if (tokenDigest === md5(session._id)) {
                // eslint-disable-next-line no-await-in-loop
                await token.del(session._id, token.TYPE_SESSION);
                return this.back();
            }
        }
        throw new InvalidTokenError(token.TYPE_TEXTS[token.TYPE_SESSION], tokenDigest);
    }

    async postDeleteAllTokens() {
        await token.delByUid(this.user._id);
        this.response.redirect = this.url('user_login');
    }

    @requireSudo
    @param('code', Types.String)
    @param('secret', Types.String)
    async postEnableTfa({ }, code: string, secret: string) {
        if (this.user._tfa) throw new AuthOperationError('2FA', 'enabled');
        if (!verifyTFA(secret, code)) throw new InvalidTokenError('2FA');
        await user.setById(this.user._id, { tfa: secret });
        this.back();
    }

    getAuthnHost() {
        return system.get('authn.host') && this.request.hostname.includes(system.get('authn.host'))
            ? system.get('authn.host') : this.request.hostname;
    }

    @requireSudo
    @param('type', Types.Range(['cross-platform', 'platform']))
    async postRegister({ }, type: 'cross-platform' | 'platform') {
        const options = await generateRegistrationOptions({
            rpName: system.get('server.name'),
            rpID: this.getAuthnHost(),
            userID: isoUint8Array.fromUTF8String(this.user._id.toString()),
            userDisplayName: this.user.uname,
            userName: `${this.user.uname}(${this.user.mail})`,
            attestationType: 'direct',
            excludeCredentials: this.user._authenticators.map((c) => ({
                id: isoBase64URL.fromBuffer(new Uint8Array(c.credentialID.buffer)),
                type: 'public-key',
            })),
            authenticatorSelection: {
                residentKey: 'required',
                userVerification: 'preferred',
                authenticatorAttachment: type,
            },
        });
        this.session.webauthnVerify = options.challenge;
        this.response.body.authOptions = options;
    }

    @requireSudo
    @param('name', Types.String)
    async postEnableAuthn({ }, name: string) {
        if (!this.session.webauthnVerify) throw new InvalidTokenError(token.TYPE_TEXTS[token.TYPE_WEBAUTHN]);
        const verification = await verifyRegistrationResponse({
            response: this.args.result,
            expectedChallenge: this.session.webauthnVerify,
            expectedOrigin: this.request.headers.origin,
            expectedRPID: this.getAuthnHost(),
        }).catch(() => { throw new ValidationError('verify'); });
        if (!verification.verified) throw new ValidationError('verify');
        const info = verification.registrationInfo;
        const id = isoBase64URL.toBuffer(info.credential.id);
        if (this.user._authenticators.find((c) => c.credentialID.buffer.toString() === id.toString())) throw new ValidationError('authenticator');
        this.user._authenticators.push({
            ...info,
            counter: info.credential.counter,
            credentialID: new Binary(id),
            credentialPublicKey: new Binary(Buffer.from(info.credential.publicKey)),
            attestationObject: new Binary(Buffer.from(info.attestationObject)),
            name,
            regat: Date.now(),
            authenticatorAttachment: this.args.result.authenticatorAttachment || 'cross-platform',
        });
        await user.setById(this.user._id, { authenticators: this.user._authenticators });
        this.back();
    }

    @requireSudo
    @param('id', Types.String)
    async postDisableAuthn({ }, id: string) {
        const authenticators = this.user._authenticators?.filter((c) => Buffer.from(c.credentialID.buffer).toString('base64') !== id);
        if (this.user._authenticators?.length === authenticators?.length) throw new ValidationError('authenticator');
        await user.setById(this.user._id, { authenticators });
        this.back();
    }

    @requireSudo
    async postDisableTfa() {
        if (!this.user._tfa) throw new AuthOperationError('2FA', 'disabled');
        await user.setById(this.user._id, undefined, { tfa: '' });
        this.back();
    }
}

function set(s: Setting, key: string, value: any) {
    if (!s) return undefined;
    if (s.family === 'setting_storage') return undefined;
    if (s.flag & setting.FLAG_DISABLED) return undefined;
    if ((s.flag & setting.FLAG_SECRET) && !value) return undefined;
    if (s.validation && !s.validation(value)) throw new ValidationError(key);
    if (s.type === 'boolean') {
        if (value === 'on') return true;
        return false;
    }
    if (s.type === 'number') {
        if (!Number.isSafeInteger(+value)) throw new ValidationError(key);
        return +value;
    }
    if (s.type === 'float') {
        if (Number.isNaN(+value)) throw new ValidationError(key);
        return +value;
    }
    if (value) {
        if (['json', 'yaml', 'markdown', 'textarea'].includes(s.type)) {
            if (!Types.Content[1](value)) throw new ValidationError(key);
        }
        if (s.type === 'text') {
            if (!Types.ShortString[1](value)) throw new ValidationError(key);
        }
    }
    if (s.subType === 'yaml') {
        try {
            yaml.load(value);
        } catch (e) {
            throw new ValidationError(key);
        }
    }
    if (s.subType === 'json') {
        try {
            JSON.parse(value);
        } catch (e) {
            throw new ValidationError(key);
        }
    }
    return value;
}

class DesktopSettingsHandler extends Handler {
    @param('category', Types.Range(['preference', 'account', 'domain']))
    async get({ }, category: string) {
        this.response.template = 'desktop_settings.html';
        this.response.body = {
            category,
            page_name: `home_${category}`,
            current: this.user,
        };
        if (category === 'preference') {
            this.response.body.settings = setting.PREFERENCE_SETTINGS;
        } else if (category === 'account') {
            this.response.body.settings = setting.ACCOUNT_SETTINGS;
        } else if (category === 'domain') {
            this.response.body.settings = setting.DOMAIN_USER_SETTINGS;
        } else throw new NotFoundError(category);
    }

    async post(args: any) {
        const $set = {};
        const booleanKeys = args.booleanKeys || {};
        delete args.booleanKeys;
        const setter = args.category === 'domain'
            ? (s) => domain.setUserInDomain(args.domainId, this.user._id, s)
            : (s) => user.setById(this.user._id, s);
        const settings = args.category === 'domain' ? setting.DOMAIN_USER_SETTINGS_BY_KEY : setting.SETTINGS_BY_KEY;
        for (const key in args) {
            const val = set(settings[key], key, args[key]);
            if (val !== undefined) $set[key] = val;
        }
        for (const key in booleanKeys) if (!args[key]) $set[key] = false;
        if (Object.keys($set).length) await setter($set);
        if (args.viewLang && args.viewLang !== this.session.viewLang) this.session.viewLang = '';
        this.back();
    }
}

class DesktopAvatarHandler extends Handler {
    @param('avatar', Types.String, true)
    async post({ }, input: string) {
        if (input) {
            if (!validate(input)) throw new ValidationError('avatar');
            await user.setById(this.user._id, { avatar: input });
        } else if (this.request.files.file) {
            const file = this.request.files.file;
            if (file.size > 8 * 1024 * 1024) throw new ValidationError('file');
            const ext = path.extname(file.originalFilename).toLowerCase();
            if (!['.jpg', '.jpeg', '.png'].includes(ext)) throw new ValidationError('file');
            await storage.put(`user/${this.user._id}/.avatar${ext}`, file.filepath, this.user._id);
            // TODO: cached avatar
            await user.setById(this.user._id, { avatar: `url:/file/${this.user._id}/.avatar${ext}` });
        } else throw new ValidationError('avatar');
        this.back();
    }
}

class UserChangemailWithCodeHandler extends Handler {
    @param('code', Types.String)
    async get(domainId: string, code: string) {
        const tdoc = await token.get(code, token.TYPE_CHANGEMAIL);
        if (!tdoc || tdoc.uid !== this.user._id) {
            throw new InvalidTokenError(token.TYPE_TEXTS[token.TYPE_CHANGEMAIL], code);
        }
        const udoc = await user.getByEmail(domainId, tdoc.email);
        if (udoc) throw new UserAlreadyExistError(tdoc.email);
        await Promise.all([
            user.setEmail(this.user._id, tdoc.email),
            token.del(code, token.TYPE_CHANGEMAIL),
        ]);
        this.response.redirect = this.url('desktop_security');
    }
}

class DesktopDomainHandler extends Handler {
    @query('all', Types.Boolean)
    async get({ }, all: boolean) {
        let ddocs: DomainDoc[] = [];
        const role: Record<string, string> = {};
        if (!all) {
            const dudict = await domain.getDictUserByDomainId(this.user._id);
            const dids = Object.keys(dudict);
            ddocs = await domain.getMulti({ _id: { $in: dids } }).toArray();
        } else {
            this.checkPriv(PRIV.USER_PRIV_VIEW_ALL_DOMAIN);
            ddocs = await domain.getMulti().toArray();
        }
        const canManage = {};
        if (this.user.hasPriv(PRIV.USER_PRIV_MANAGE_ALL_DOMAIN)) {
            for (const ddoc of ddocs) {
                canManage[ddoc._id] = true;
                role[ddoc._id] = 'root';
            }
        } else {
            for (const ddoc of ddocs) {
                // eslint-disable-next-line no-await-in-loop
                const udoc = await user.getById(ddoc._id, this.user._id);
                canManage[ddoc._id] = udoc.hasPerm(PERM.USER_PERM_EDIT_DOMAIN);
                role[ddoc._id] = udoc.role;
            }
        }
        this.response.template = 'desktop_domain.html';
        this.response.body = {
            ddocs: ddocs.map((ddoc) => ({
                ...ddoc,
                avatarUrl: ddoc.avatar ? avatar(ddoc.avatar, 32) : '/img/team_avatar.png',
            })),
            canManage,
            role,
            canCreate: this.user.hasPriv(PRIV.USER_PRIV_CREATE_DOMAIN),
            canJoin: this.user.hasPriv(PRIV.USER_PRIV_USER_PROFILE),
            pinnedDomains: this.user.pinnedDomains || [],
        };
    }

    @param('id', Types.String)
    @param('star', Types.Boolean)
    async postStar({ }, id: string, star = false) {
        if (star) await user.setById(this.user._id, { pinnedDomains: [...this.user.pinnedDomains, id] });
        else user.setById(this.user._id, { pinnedDomains: this.user.pinnedDomains.filter((i) => i !== id) });
        this.back({ star });
    }

    @param('id', Types.String)
    async postLeave({ }, id: string) {
        if (id === 'system') throw new BadRequestError();
        const ddoc = await domain.get(id);
        if (!ddoc) throw new NotFoundError(id);
        await domain.setJoin(id, this.user._id, false);
        this.back();
    }
}

class DesktopDomainCreateHandler extends Handler {
    async get() {
        this.response.template = 'domain_create.html';
    }

    @param('id', Types.DomainId)
    @param('name', Types.Title)
    @param('bulletin', Types.Content)
    @param('avatar', Types.Content, true)
    // eslint-disable-next-line ts/no-shadow
    async post(_: string, id: string, name: string, bulletin: string, avatar: string) {
        const doc = await domain.get(id);
        if (doc) throw new DomainAlreadyExistsError(id);
        avatar ||= this.user.avatar || `gravatar:${this.user.mail}`;
        const domainId = await domain.add(id, this.user._id, name, bulletin);
        // When this domain is deleted but previously added to user's list we shouldn't push it again
        const push = !this.user.pinnedDomains?.includes(domainId);
        await Promise.all([
            domain.edit(domainId, { avatar }),
            domain.setUserRole(domainId, this.user._id, 'root'),
            push
                ? user.setById(this.user._id, undefined, undefined, { pinnedDomains: domainId })
                : Promise.resolve(),
        ]);
        this.response.redirect = this.url('domain_dashboard', { domainId });
        this.response.body = { domainId };
    }
}

class DesktopMessagesHandler extends Handler {
    async get() {
        // TODO(iceboy): projection, pagination.
        const messages = await message.getByUser(this.user._id);
        const uids = new Set<number>([
            ...messages.map((mdoc) => mdoc.from),
            ...messages.flatMap((mdoc) => mdoc.to),
        ]);
        const udict = await user.getList('system', Array.from(uids));
        // TODO(twd2): improve here:
        const parsed = {};
        for (const m of messages) {
            const raw = m.from === this.user._id ? m.to : m.from;
            const targetArr = Array.isArray(raw) ? raw : [raw];
            for (const target of targetArr) {
                parsed[target] ||= {
                    _id: target,
                    udoc: { ...udict[target], avatarUrl: avatar(udict[target].avatar) },
                    messages: [],
                };
                parsed[target].messages.push(m);
            }
        }
        await user.setById(this.user._id, { unreadMsg: 0 });
        this.response.body = { messages: parsed };
        this.response.template = 'desktop_messages.html';
    }

    @param('uid', Types.Int)
    @param('content', Types.Content)
    async postSend({ }, uid: number, content: string) {
        this.checkPriv(PRIV.USER_PRIV_SEND_MESSAGE);
        const udoc = await user.getById('system', uid);
        if (!udoc) throw new UserNotFoundError(uid);
        if (udoc.avatar) udoc.avatarUrl = avatar(udoc.avatar);
        const mdoc = await message.send(this.user._id, uid, content, message.FLAG_UNREAD);
        this.back({ mdoc, udoc });
    }

    @param('bubbleId', Types.ObjectId)
    async postDeleteMessage({ }, bubbleId: ObjectId) {
        const msg = await message.get(bubbleId);
        if (msg.from === this.user._id) await message.del(bubbleId);
        else throw new PermissionError();
        this.back();
    }
}

export const inject = { geoip: { required: false }, oauth: {} };
export function apply(ctx: Context) {
    registerShellContext('desktop', buildDesktopShellContext);
    ctx.Route('desktop_settings_api', '/api/desktop/settings', DesktopSettingsApiHandler);
    ctx.Route('desktop', '/', DesktopHandler);
    ctx.Route('desktop_security', '/desktop/security', DesktopSecurityHandler, PRIV.USER_PRIV_USER_PROFILE);
    ctx.Route('user_changemail_with_code', '/desktop/changeMail/:code', UserChangemailWithCodeHandler, PRIV.USER_PRIV_USER_PROFILE);
    ctx.Route('desktop_settings', '/desktop/settings/:category', DesktopSettingsHandler, PRIV.USER_PRIV_USER_PROFILE);
    ctx.Route('desktop_avatar', '/desktop/avatar', DesktopAvatarHandler, PRIV.USER_PRIV_USER_PROFILE);
    ctx.Route('desktop_domain', '/desktop/domain', DesktopDomainHandler, PRIV.USER_PRIV_USER_PROFILE);
    ctx.Route('desktop_domain_create', '/desktop/domain/create', DesktopDomainCreateHandler, PRIV.USER_PRIV_CREATE_DOMAIN);
    ctx.Route('desktop_messages', '/desktop/messages', DesktopMessagesHandler, PRIV.USER_PRIV_USER_PROFILE);

    async function notifyMessage(uid: number[], mdoc: any, h) {
        const udoc = (await user.getById('system', mdoc.from))!;
        return {
            operation: 'event',
            channels: uid.map((u) => `message:${u}`),
            payload: { udoc: { ...udoc.serialize(h) as any, avatarUrl: avatar(udoc.avatar, 128) }, mdoc },
        };
    }

    ctx.on('subscription/init', (h, privileged) => {
        if (!privileged) return;
        h.ctx.on('user/message', async (uid, mdoc) => {
            h.send(await notifyMessage(uid, mdoc, h));
        });
    });

    ctx.on('subscription/enable', (channel, h, privileged) => {
        if (!channel.startsWith('message:') || privileged) return;
        const uid = +channel.split(':')[1];
        h.ctx.on('user/message', async (uids, mdoc) => {
            if (!uids.includes(uid)) return;
            h.send(await notifyMessage([uid], mdoc, h));
        });
    });

    ctx.on('subscription/subscribe', (channel, udoc) => { // eslint-disable-line consistent-return
        if (channel === 'message' && udoc.hasPriv(PRIV.USER_PRIV_USER_PROFILE)) {
            return {
                ok: true,
                channel: `message:${udoc._id}`,
            };
        }
    });
}