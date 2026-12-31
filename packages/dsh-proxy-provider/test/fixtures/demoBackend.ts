import { observeCatalog } from '../../src/client/app/modelCatalog.ts';
import { hasCurrentSettings, proxyStore, revokeAccess } from '../../src/client/app/proxyStore.ts';
import type { FileTransfer } from '../../src/client/features/import-export/hooks/useImportExportHandlers.ts';
import { profileSession } from '../../src/client/features/profiles/profileSession.ts';
import type { KalexProviderProxyConfig, ProxyStateSnapshot, SanitizedProxyConfig } from '../../src/shared/models/ProxyModels.ts';
import { compileRoutingTable, createRouteOrder } from '../../src/shared/utils/providerRouting.ts';
import { available, providers as catalog } from './providers.ts';

export const initialConfig: SanitizedProxyConfig = {
    defaultTestUrl: 'https://check.example',
    providerBindings: { 'openai-hub': 'studio' },
    profiles: [
        {
            id: 'studio',
            name: 'Studio EU',
            host: 'eu.proxy.example',
            port: 8443,
            protocol: 'https',
            ignoreSslErrors: false,
            auth: { enabled: false, hasCredentials: false, usernameMask: '' }
        },
        {
            id: 'build',
            name: 'Build network',
            host: 'build.proxy.example',
            port: 1080,
            protocol: 'socks5',
            ignoreSslErrors: false,
            auth: { enabled: true, hasCredentials: true, usernameMask: 'd***o' }
        }
    ]
};

const { providers, ordered } = createRouteOrder().prepare(catalog, initialConfig.providerBindings);

export function demoState(config: SanitizedProxyConfig = initialConfig): ProxyStateSnapshot {
    const { routes, conflicts } = compileRoutingTable(ordered, config, false);
    return { providers, config, routes, conflicts };
}

// Тесты и демо не читают и не записывают файлы, не открывают сетевые соединения и не хранят логины и пароли.
function demoExport(config: SanitizedProxyConfig, encryptedCredentials: boolean) {
    return {
        ...config,
        version: 1,
        exportedAt: new Date().toISOString(),
        encryptedCredentials,
        profiles: config.profiles.map(profile =>
            encryptedCredentials && profile.auth.hasCredentials
                ? { ...profile, auth: { ...profile.auth, exportCipher: 'synthetic' } }
                : profile
        )
    };
}

function encryptedExample(buildId: string, mixed = false) {
    const data = demoExport(initialConfig, true);
    return JSON.stringify({
        ...data,
        profiles: data.profiles.map(profile =>
            profile.id === 'build' ? { ...profile, id: buildId, auth: { ...profile.auth, ...(mixed && { cipher: 'local' }) } } : profile
        )
    });
}

export const demoFiles = {
    sample: async () => encryptedExample('build'),
    download: () => {}
} satisfies FileTransfer;

export const withoutCredentials: SanitizedProxyConfig = {
    ...initialConfig,
    profiles: initialConfig.profiles.map(p => ({ ...p, auth: { enabled: false, hasCredentials: false, usernameMask: '' } }))
};

export const fileChoices = [
    'encrypted',
    'newId',
    'plain',
    'emptyList',
    'invalidJson',
    'invalidFormat',
    'invalidProfile',
    'mixedCredentials',
    'missingCredentials',
    'unreadable'
] as const;
export type FileChoice = (typeof fileChoices)[number];

export async function readExample(choice: FileChoice | null) {
    switch (choice) {
        case 'encrypted':
            return demoFiles.sample();
        case 'newId':
            return encryptedExample('build-new');
        case 'plain':
            return JSON.stringify(withoutCredentials);
        case 'emptyList':
            return JSON.stringify({ profiles: [], providerBindings: {} });
        case 'invalidJson':
            return '{';
        case 'invalidFormat':
            return JSON.stringify({ profiles: 'wrong' });
        case 'invalidProfile':
            return JSON.stringify({ profiles: [{}] });
        case 'mixedCredentials':
            return encryptedExample('build-new', true);
        case 'missingCredentials':
            return JSON.stringify({ ...demoExport(initialConfig, true), profiles: initialConfig.profiles });
        case 'unreadable':
            throw new Error('Synthetic read failure');
        case null:
            return null;
    }
}

const delay = () => new Promise<void>(resolve => setTimeout(resolve, 1500));

const plainDemoFiles = {
    ...demoFiles,
    async sample() {
        await delay();
        return JSON.stringify(withoutCredentials);
    }
};

export const samples = {
    slow: plainDemoFiles,
    revokeImport: {
        ...demoFiles,
        sample() {
            // Отзыв во время чтения не должен позволить старому файлу заменить сохранённые профили.
            const read = plainDemoFiles.sample();
            revokeAccess();
            return read;
        }
    }
};

function sanitize(input: KalexProviderProxyConfig, saved: SanitizedProxyConfig, decrypt = false): SanitizedProxyConfig {
    return {
        defaultTestUrl: input.defaultTestUrl || saved.defaultTestUrl,
        providerBindings: input.providerBindings ?? saved.providerBindings,
        profiles: input.profiles.map(({ auth, ...profile }) => {
            // Как на Host, пропуск данных файла не очищает авторизацию прежнего профиля с тем же ID.
            const old = saved.profiles.find(p => p.id === profile.id)?.auth;
            const replacement = auth?.username?.trim() || auth?.password || (decrypt && auth?.exportCipher);
            const hasCredentials = Boolean(auth?.enabled && (replacement || (!auth.clearCredentials && old?.hasCredentials)));
            const usernameMask = hasCredentials ? (replacement ? 'd***o' : (old?.usernameMask ?? '')) : '';
            return { ...profile, auth: { enabled: Boolean(auth?.enabled), hasCredentials, usernameMask } };
        })
    };
}

export const scenarios = [
    'normal',
    'chooseFile',
    'conflict',
    'empty',
    'loading',
    'loadError',
    'denied',
    'slow',
    'revokeImport',
    'bindError'
] as const;
export const failures = [
    'failSave',
    'lostWriteReply',
    'failTest',
    'failTcp',
    'failTls',
    'failPassword',
    'failTransfer',
    'failDownload',
    'revokeReply'
] as const;
export type Failure = (typeof failures)[number];

export function createDemoBackend() {
    let config = initialConfig;
    let scenario: (typeof scenarios)[number] = 'normal';
    let rejectBinding = false;
    let catalogState: 'empty' | 'error' | 'ready' = 'ready';
    const models = observeCatalog({
        async readCatalog() {
            if (catalogState === 'error') throw new Error('Synthetic catalog failure');
            return { status: 'ready', value: { routableProviders: catalogState === 'empty' ? [] : [...available] } };
        }
    });
    let failure: Failure | undefined;
    let onConsumed: (() => void) | undefined;
    function consume(key: Failure) {
        if (failure !== key) return false;
        failure = undefined;
        onConsumed?.();
        onConsumed = undefined;
        return true;
    }
    function show() {
        proxyStore.publish({ ...demoState(config), loading: false, error: null, routableProviders: available });
    }
    function canChangeProfile(id: string) {
        const { saving, testing } = profileSession.current;
        if (saving || testing || proxyStore.snapshot.writing || !hasCurrentSettings(proxyStore.snapshot)) return false;
        return config.profiles.some(p => p.id === id);
    }
    function removeProfile(id: string) {
        if (!canChangeProfile(id)) return;
        config = {
            ...config,
            profiles: config.profiles.filter(p => p.id !== id),
            providerBindings: Object.fromEntries(
                Object.entries(config.providerBindings).map(([key, value]) => [key, value === id ? null : value])
            )
        };
        proxyStore.publish(demoState(config));
    }
    return {
        show,
        revokeAccess,
        removeProfile,
        addStudioAssignment() {
            if (!canChangeProfile('studio') || config.providerBindings['deepseek-account'] === 'studio') return;
            config = { ...config, providerBindings: { ...config.providerBindings, 'deepseek-account': 'studio' } };
            void proxyStore.refresh();
        },
        removeEditedProfile() {
            const { draft, isNew } = profileSession.current;
            if (draft && !isNew) removeProfile(draft.id);
        },
        startDownload() {
            if (consume('failDownload')) throw new Error('Synthetic download failure');
        },
        refreshCatalog(state: typeof catalogState) {
            catalogState = state;
            models.refresh();
        },
        reset(mode: (typeof scenarios)[number]) {
            models.dispose();
            scenario = mode;
            rejectBinding = mode === 'bindError';
            failure = undefined;
            onConsumed = undefined;
            if (mode === 'denied') return revokeAccess();
            proxyStore.cancelRefresh();
            config =
                mode === 'empty'
                    ? { ...initialConfig, profiles: [], providerBindings: {} }
                    : mode === 'conflict'
                      ? { ...initialConfig, providerBindings: { 'openai-hub': 'studio', 'deepseek-account': 'build' } }
                      : initialConfig;
            show();
            if (mode === 'loading') proxyStore.publish({ loading: true });
            if (mode === 'loadError') proxyStore.publish({ error: 'Failed to load proxy settings' });
        },
        failNext(key?: Failure, consumed?: () => void) {
            failure = key;
            onConsumed = consumed;
        },
        async request(url: string, init: RequestInit): Promise<Response> {
            if (scenario === 'slow' || scenario === 'bindError') {
                const owner = proxyStore.lifetime;
                await delay();
                if (owner !== proxyStore.lifetime) return new Response(null, { status: 409 });
            }
            if (scenario === 'denied') return new Response(null, { status: 403 });
            const body = JSON.parse(String(init.body ?? '{}'));
            const operation = url.split('/').at(-1);
            if (operation === 'export' || operation === 'import') {
                if (consume('failTransfer')) return Response.json({ ok: false }, { status: 400 });
                if (consume('revokeReply')) {
                    // Успех из прежней сессии не должен примениться даже после восстановления доступа.
                    const reply = operation === 'import' ? { ok: true, ...demoState() } : { ok: true, exportData: config };
                    revokeAccess();
                    await delay();
                    return Response.json(reply);
                }
            }
            switch (operation) {
                case 'config':
                    if (consume('failSave')) return Response.json({ ok: false }, { status: 400 });
                    config = sanitize(body, config);
                    break;
                case 'bind':
                    if (rejectBinding) {
                        rejectBinding = false;
                        return new Response(null, { status: 502 });
                    }
                    config = { ...config, providerBindings: { ...config.providerBindings, [body.providerId]: body.profileId } };
                    break;
                case 'test': {
                    if (consume('failTcp'))
                        return Response.json({
                            ok: false,
                            tcpOk: false,
                            httpOk: false,
                            tcpTimeoutMs: 5000,
                            failureReason: 'testTcpUnreachable'
                        });
                    const target = typeof body.testUrl === 'string' ? body.testUrl.trim() : '';
                    if (target && (!/^https?:\/\//i.test(target) || !URL.canParse(target)))
                        return Response.json({ ok: false, tcpOk: true, httpOk: false, tcpLatencyMs: 18, failureReason: 'testInvalidUrl' });
                    if (consume('failTls'))
                        return Response.json({ ok: false, tcpOk: true, httpOk: false, tcpLatencyMs: 18, failureReason: 'testTlsError' });
                    const failed = consume('failTest');
                    return Response.json({
                        ok: !failed,
                        tcpOk: true,
                        httpOk: !failed,
                        tcpLatencyMs: 18,
                        latencyMs: 86,
                        status: failed ? 407 : 200,
                        ...(failed && { failureReason: 'testProxyAuthRequired' })
                    });
                }
                case 'import':
                    if (body.password && consume('failPassword'))
                        return Response.json({ ok: false, error: 'Invalid password for encrypted credentials' }, { status: 400 });
                    config = sanitize(body.payload.config ?? body.payload, config, Boolean(body.password && !body.skipCredentials));
                    break;
                case 'export':
                    return Response.json({
                        ok: true,
                        exportData: demoExport(config, Boolean(body.includeCredentials))
                    });
                case 'state':
                    if (proxyStore.snapshot.error === 'proxyOwnerRequired') proxyStore.publish({ routableProviders: available });
                    break;
                default:
                    throw new Error('Unexpected demo operation');
            }
            if (operation !== 'state' && consume('lostWriteReply')) throw new Error('Synthetic lost write reply');
            return Response.json({ ok: true, ...demoState(config) });
        }
    };
}
