// @vitest-environment jsdom
import { act } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { proxyLogger } from '../src/client/app/proxyLogger.ts';
import * as notifications from '../src/client/app/proxyNotifications.ts';
import { proxyStore } from '../src/client/app/proxyStore.ts';
import type { FileTransfer } from '../src/client/features/import-export/hooks/useImportExportHandlers.ts';
import { ProviderCardProxyEntry } from '../src/client/features/provider-card/components/ProviderCardProxyEntry.tsx';
import { ModelsFooterProxyEntry } from '../src/client/features/settings-modal/components/ModelsFooterProxyEntry.tsx';
import { ProxySettingsPage } from '../src/client/features/settings-modal/components/ProxySettingsPage.tsx';
import { ProxyTestId } from '../src/shared/constants/testId.ts';
import { demoFiles, demoState, initialConfig, withoutCredentials } from './fixtures/demoBackend.ts';
import {
    backend,
    button,
    byId,
    calls,
    click,
    enter,
    get,
    host,
    input,
    prompt,
    request,
    root,
    setupSettingsEditor
} from './fixtures/settingsEditor.ts';

const t = (key: string) => key;
const plain = JSON.stringify(initialConfig);
const password = () => get('input[type=password]');
const importFailure = 'Failed to import proxy configuration';
const exportFailure = 'Failed to export proxy configuration';
const profile = { id: 'one', name: 'First', host: 'proxy.example', port: 8080 };

function fail(): never {
    throw new Error('private-fragment');
}

function page(files?: FileTransfer) {
    return act(() => root.render(<ProxySettingsPage view="page" t={t} active="en" {...(files && { files })} />));
}

setupSettingsEditor();
beforeEach(() => {
    vi.spyOn(notifications, 'notifyProxy');
    vi.spyOn(proxyLogger, 'error').mockImplementation(() => {});
});

describe('Proxy transfers (integration with the synthetic Host)', () => {
    it.each(['page', 'models', 'card'])('keeps password errors local and reports only the confirmed import from %s', async entry => {
        const profiles = initialConfig.profiles.map(item => ({ ...item, auth: { ...item.auth, exportCipher: 'synthetic' } }));
        const files = {
            ...demoFiles,
            sample: async () => JSON.stringify({ profiles: [], config: { ...initialConfig, profiles } })
        };
        if (entry === 'page') await page(files);
        else {
            await act(() =>
                root.render(
                    <>
                        <ModelsFooterProxyEntry active="en" t={t} files={files} />
                        <ProviderCardProxyEntry provider={{ provider: 'deepseek-account' }} configured keyConfigured t={t} />
                    </>
                )
            );
            await click('Proxy settings', entry === 'card' ? get(byId(ProxyTestId.providerCard('deepseek-account'))) : host);
        }
        await click('Import');
        await click('Decrypt & Import');
        expect(password().closest('label')?.textContent).toContain('Please enter the password');
        expect(calls('import')).toHaveLength(0);
        await enter(password(), 'synthetic');
        backend.failNext('failPassword');
        await click('Decrypt & Import');
        expect(password().closest('label')?.textContent).toContain('Invalid password');
        expect(notifications.notifyProxy).not.toHaveBeenCalled();
        await enter(password(), 'corrected');
        await click('Decrypt & Import');
        expect(host.querySelector('input[type=password]')).toBeNull();
        expect(calls('import')).toHaveLength(2);
        expect(notifications.notifyProxy).toHaveBeenCalledExactlyOnceWith('importSuccess', 'success', 2);
    });

    it('offers a single warning after skipping damaged encrypted credentials without sending the password', async () => {
        await page(demoFiles);
        await click('Import');
        await enter(password(), 'synthetic');
        const error = 'Invalid encrypted credential format in import file';
        request.mockResolvedValueOnce(Response.json({ ok: false, error }, { status: 400 }));
        await click('Decrypt & Import');
        expect(get('[role=dialog]').textContent).toContain(error);
        expect(password().closest('label')?.textContent).not.toContain(error);
        expect(notifications.notifyProxy).not.toHaveBeenCalled();
        await click('Import Without Credentials');
        expect(JSON.parse(String(calls('import').at(-1)?.[1].body))).toMatchObject({ password: '', skipCredentials: true });
        expect(host.textContent).not.toContain(error);
        expect(notifications.notifyProxy).toHaveBeenCalledExactlyOnceWith('importWithoutCredentials', 'warning', 2);
    });

    it('accepts a password challenge from the Host without exposing it as a general failure', async () => {
        await page({ ...demoFiles, sample: async () => plain });
        const error = 'PASSWORD_REQUIRED: This export file contains encrypted credentials. Please enter the decryption password.';
        request.mockResolvedValueOnce(Response.json({ ok: false, error }, { status: 400 }));
        await click('Import');
        expect(password().closest('label')?.textContent).toContain(error);
        expect(notifications.notifyProxy).not.toHaveBeenCalled();
        await enter(password(), 'synthetic');
        await click('Decrypt & Import');
        expect(calls('import')).toHaveLength(2);
        expect(notifications.notifyProxy).toHaveBeenCalledExactlyOnceWith('importSuccess', 'success', 2);
    });

    it('shows a request size rejection beside the file picker and allows a new selection', async () => {
        await page({ ...demoFiles, sample: async () => plain });
        const error = 'Request body too large';
        request.mockResolvedValueOnce(Response.json({ ok: false, error }, { status: 400 }));
        await click('Import');
        expect(host.textContent).toContain(error);
        expect(notifications.notifyProxy).not.toHaveBeenCalled();
        await click('Import');
        expect(host.textContent).not.toContain(error);
        expect(notifications.notifyProxy).toHaveBeenCalledExactlyOnceWith('importSuccess', 'success', 2);
    });

    it('counts the profiles accepted by the Host, not the file contents or a concurrent refresh', async () => {
        const profiles = initialConfig.profiles.slice(0, 1);
        const files = { ...demoFiles, sample: async () => JSON.stringify({ profiles: [...initialConfig.profiles, profile] }) };
        await page(files);
        const write = Promise.withResolvers<Response>();
        request.mockReturnValueOnce(write.promise);
        await click('Import');
        await act(() => proxyStore.refresh());
        expect(notifications.notifyProxy).not.toHaveBeenCalled();
        await act(async () => write.resolve(Response.json({ ok: true, ...demoState({ ...initialConfig, profiles }) })));
        await page(files);
        expect(calls('import')).toHaveLength(1);
        expect(calls('state')).toHaveLength(2);
        expect(proxyStore.snapshot.config.profiles).toHaveLength(2);
        expect(notifications.notifyProxy).toHaveBeenCalledExactlyOnceWith('importSuccess', 'success', 1);
    });

    it.each([
        ['incomplete', { profiles: [{}] }],
        ['mixed', { profiles: [profile, null] }],
        ['duplicate', { profiles: [profile, { ...profile, id: ' one ' }] }],
        ['nested', { profiles: [profile], config: { profiles: [{}] } }],
        ['encrypted mixed', { encryptedCredentials: true, config: { profiles: [profile, { auth: { exportCipher: 'synthetic' } }] } }],
        ['encrypted with plain data', { encryptedCredentials: true, profiles: [{ ...profile, auth: { username: 'fixture' } }] }],
        ['encrypted with local data', { profiles: [{ ...profile, auth: { enabled: true, exportCipher: 'portable', cipher: 'local' } }] }],
        [
            'protected envelope with local data',
            { encryptedCredentials: true, config: { profiles: [{ ...profile, auth: { enabled: true, cipher: 'local' } }] } }
        ],
        [
            'different credential formats across profiles',
            {
                profiles: [
                    { ...profile, auth: { exportCipher: 'portable' } },
                    { ...profile, id: 'two', auth: { enabled: true, cipher: 'local' } }
                ]
            }
        ],
        ['encrypted with clear flag', { profiles: [{ ...profile, auth: { exportCipher: 'synthetic', clearCredentials: true } }] }],
        [
            'missing protected data',
            { encryptedCredentials: true, profiles: [{ ...profile, auth: { enabled: true, hasCredentials: true } }] }
        ],
        [
            'empty protected data',
            { config: { encryptedCredentials: true, profiles: [{ ...profile, auth: { hasCredentials: true, exportCipher: '' } }] } }
        ],
        [
            'blank protected data',
            { encryptedCredentials: true, config: { profiles: [{ ...profile, auth: { hasCredentials: true, exportCipher: '   ' } }] } }
        ],
        ['protected mask without data', { encryptedCredentials: true, profiles: [{ ...profile, auth: { usernameMask: 'd***o' } }] }],
        [
            'missing data on another profile',
            {
                profiles: [
                    { ...profile, auth: { exportCipher: 'portable' } },
                    { ...profile, id: 'two', auth: { hasCredentials: true } }
                ]
            }
        ],
        ['empty id', { profiles: [{ ...profile, id: ' ' }] }],
        ['untrimmed authenticated id', { profiles: [{ ...profile, id: ' build ', auth: { enabled: true } }] }],
        ['empty name', { profiles: [{ ...profile, name: ' ' }] }],
        ['invalid host', { profiles: [{ ...profile, host: 'https://' }] }],
        ['unsupported protocol', { profiles: [{ ...profile, protocol: 'ftp' }] }],
        ['invalid flag', { profiles: [{ ...profile, ignoreSslErrors: 'false' }] }],
        ['invalid encryption flag', { config: { profiles: [profile], encryptedCredentials: 'false' } }],
        ['invalid auth shape', { profiles: [{ ...profile, auth: null }] }],
        ['invalid auth', { profiles: [{ ...profile, auth: { enabled: 'false' } }] }],
        ['invalid auth override', { profiles: [{ ...profile, auth: { clearCredentials: 'true' } }] }],
        ['invalid auth data type', { profiles: [{ ...profile, auth: { password: [] } }] }],
        ['invalid auth mask', { profiles: [{ ...profile, auth: { usernameMask: false } }] }],
        ['invalid encrypted field', { profiles: [{ ...profile, auth: { exportCipher: 42 } }] }],
        ['zero port', { profiles: [{ ...profile, port: 0 }] }],
        ['large port', { profiles: [{ ...profile, port: '65536' }] }],
        ['fractional port', { profiles: [{ ...profile, port: 80.5 }] }],
        ['coerced port', { profiles: [{ ...profile, port: true }] }],
        ['wrong assignment type', { profiles: [profile], providerBindings: [] }],
        ['empty provider id', { profiles: [profile], providerBindings: { '': 'one' } }],
        ['dropped provider id', { profiles: [profile], providerBindings: { ['__proto__']: 'one' } }],
        ['missing target', { config: { profiles: [profile], providerBindings: { provider: 'missing' } } }],
        ['untrimmed target', { profiles: [profile], providerBindings: { provider: ' one ' } }],
        ['invalid target type', { profiles: [profile], providerBindings: { provider: 0 } }]
    ] as const)('rejects %s before prompting or replacing settings', async (_, payload) => {
        await page({ ...demoFiles, sample: async () => JSON.stringify(payload) });
        const saved = proxyStore.snapshot.config;
        await click('Import');
        expect(request).not.toHaveBeenCalled();
        expect(proxyStore.snapshot.config).toBe(saved);
        expect(host.querySelector('[role=dialog]')).toBeNull();
        expect(get('[role=alert]').textContent).toBe('Invalid proxy settings file. Check the profiles and assignments.');
        expect(notifications.notifyProxy).not.toHaveBeenCalled();
        expect(proxyLogger.error).not.toHaveBeenCalled();
    });

    it.each([
        ['empty list', { profiles: [] }, 0],
        ['nested empty list', { config: { profiles: [], providerBindings: { provider: null } } }, 0],
        ['minimal profile', { profiles: [profile] }, 1],
        ['plain export with a mask', { ...initialConfig, encryptedCredentials: false }, 2],
        ['normalized id without auth', { profiles: [{ ...profile, id: ' one ' }], providerBindings: { custom: 'one' } }, 1],
        [
            'legacy fields',
            {
                config: {
                    profiles: [{ ...profile, protocol: 'SOCKS5', host: 'https://proxy.example:1080/path', port: '1080' }],
                    providerBindings: { custom: 'one', other: null }
                }
            },
            1
        ]
    ] as const)('passes a compatible %s unchanged to the Host', async (_, payload, count) => {
        await page({ ...demoFiles, sample: async () => JSON.stringify(payload) });
        const state = demoState({ ...initialConfig, profiles: initialConfig.profiles.slice(0, count), providerBindings: {} });
        request.mockResolvedValueOnce(Response.json({ ok: true, ...state }));
        await click('Import');
        expect(calls('import')).toHaveLength(1);
        expect(JSON.parse(String(calls('import')[0]?.[1].body)).payload).toEqual(payload);
        expect(notifications.notifyProxy).toHaveBeenCalledExactlyOnceWith('importSuccess', 'success', count);
    });

    it.each(['password', 'skip'])('allows a protected export without stored credentials via %s', async mode => {
        const payload = { ...withoutCredentials, encryptedCredentials: true };
        await page({ ...demoFiles, sample: async () => JSON.stringify(payload) });
        await click('Import');
        expect(request).not.toHaveBeenCalled();
        if (mode === 'password') await enter(password(), 'synthetic');
        await click(mode === 'password' ? 'Decrypt & Import' : 'Import Without Credentials');
        expect(calls('import')).toHaveLength(1);
        expect(JSON.parse(String(calls('import')[0]?.[1].body))).toMatchObject({ payload, skipCredentials: mode === 'skip' });
        if (mode === 'password') expect(notifications.notifyProxy).toHaveBeenCalledExactlyOnceWith('importSuccess', 'success', 2);
        else expect(notifications.notifyProxy).toHaveBeenCalledExactlyOnceWith('importWithoutCredentials', 'warning', 2);
    });

    it.each([
        ['private-fragment', 'Invalid JSON file for proxy settings import'],
        ['null', 'Invalid import file: expected a JSON object'],
        ['[]', 'Invalid import file: expected a JSON object'],
        ['{"encryptedCredentials":true,"profiles":"wrong"}', 'Invalid import file: "profiles" array is required']
    ] as const)('keeps malformed input local and clears the error on picker cancellation: %s', async (text, message) => {
        const sample = vi.fn<() => Promise<string | null>>().mockResolvedValueOnce(text).mockResolvedValueOnce(null);
        await page({ ...demoFiles, sample });
        await click('Import');
        expect(host.textContent).toContain(message);
        expect(host.textContent).not.toContain('private-fragment');
        expect(host.querySelector('input[type=password]')).toBeNull();
        await click('Import');
        expect(host.textContent).not.toContain(message);
        expect(button('Import').disabled).toBe(false);
        expect(request).not.toHaveBeenCalled();
        expect(notifications.notifyProxy).not.toHaveBeenCalled();
    });

    it.each([false, true])('imports the demo export with its original credentials flag: %s', async encrypted => {
        let file: string | null = null;
        await page({
            sample: async () => file,
            download: data => {
                file = JSON.stringify(data);
            }
        });
        await click('Export');
        if (encrypted) {
            await act(() => get('input[type=checkbox]').click());
            await enter(password(), 'synthetic');
        }
        await click('Download Export');
        expect(notifications.notifyProxy).not.toHaveBeenCalled();
        await click('Import');
        if (encrypted) {
            expect(calls('import')).toHaveLength(0);
            await enter(password(), 'synthetic');
            await click('Decrypt & Import');
        }
        expect(calls('import')).toHaveLength(1);
        expect(proxyStore.snapshot.config).toEqual(initialConfig);
        expect(notifications.notifyProxy).toHaveBeenCalledExactlyOnceWith('importSuccess', 'success', 2);
    });

    it('discards a cancelled encrypted import and starts each requested download without a success notification', async () => {
        const download = vi.fn(demoFiles.download);
        await page({ ...demoFiles, download });
        await click('Import');
        await enter(password(), 'discarded');
        await click('Cancel');
        await click('Export');
        await click('Cancel');
        expect(request).not.toHaveBeenCalled();
        await click('Export');
        await click('Download Export');
        await click('Export');
        await act(() => get('input[type=checkbox]').click());
        await click('Download Export');
        expect(password().closest('label')?.textContent).toContain('Please enter a password');
        expect(download).toHaveBeenCalledOnce();
        await enter(password(), 'synthetic');
        await click('Download Export');
        expect(download).toHaveBeenCalledTimes(2);
        expect(calls('export')).toHaveLength(2);
        expect(notifications.notifyProxy).not.toHaveBeenCalled();
    });

    it.each(['Choose JSON file', 'Cancel'])('returns focus to Import after saving and cancelling via %s', async action => {
        const activation = { isActive: false };
        vi.stubGlobal('navigator', { userActivation: activation });
        await page();
        const picker = get('input[type=file]');
        const open = vi.spyOn(picker, 'click').mockImplementation(() => {});
        await click('Edit');
        await enter(input(), 'Saved before import');
        await click('Import');
        await click('Save', prompt());
        expect(calls('config')).toHaveLength(1);
        expect(open).not.toHaveBeenCalled();
        activation.isActive = true;
        await act(() => button(action).focus());
        await click(action);
        if (action === 'Choose JSON file') {
            expect(open).toHaveBeenCalledOnce();
            await act(() => {
                picker.dispatchEvent(new Event('cancel', { bubbles: true }));
            });
        } else expect(open).not.toHaveBeenCalled();
        expect(document.activeElement === button('Import')).toBe(true);
        expect(host.textContent).not.toContain('Choose JSON file');
        expect(calls('import')).toHaveLength(0);
        expect(notifications.notifyProxy).not.toHaveBeenCalled();
    });

    it.each(['read', 'download'])('reports one safe local %s failure and leaves a retry available', async operation => {
        await page({ sample: fail, download: fail });
        if (operation === 'read') {
            await click('Import');
            expect(calls('import')).toHaveLength(0);
            expect(button('Import').disabled).toBe(false);
        } else {
            await click('Export');
            await click('Download Export');
            expect(button('Download Export').disabled).toBe(false);
        }
        expect(proxyLogger.error).toHaveBeenCalledExactlyOnceWith('Proxy Provider: file transfer failed', {
            event: 'proxy_file_failed',
            operation: operation === 'read' ? 'import' : 'export'
        });
        expect(host.textContent).not.toContain('private-fragment');
        expect(notifications.notifyProxy).toHaveBeenCalledExactlyOnceWith(operation === 'read' ? importFailure : exportFailure, 'error');
    });

    it.each(['plain', 'password', 'skip'])('closes an unconfirmed %s import without inviting a second write', async mode => {
        await page(
            mode === 'plain' ? { ...demoFiles, sample: async () => JSON.stringify({ profiles: [], providerBindings: {} }) } : demoFiles
        );
        request.mockImplementationOnce(async (url, init) => {
            await backend.request(url, init);
            throw new Error('lost reply');
        });
        await click('Import');
        if (mode === 'password') {
            await enter(password(), 'synthetic');
            await click('Decrypt & Import');
        } else if (mode === 'skip') await click('Import Without Credentials');
        expect(calls('import')).toHaveLength(1);
        expect(calls('state')).toHaveLength(1);
        expect(proxyStore.snapshot.config.profiles).toHaveLength(mode === 'plain' ? 0 : 2);
        expect(host.querySelector('[role=dialog]')).toBeNull();
        expect(notifications.notifyProxy).toHaveBeenCalledExactlyOnceWith('importUnconfirmed', 'error');
    });

    it.each(['Import', 'Export'])('keeps the %s prompt for explicit retry and reports only one general failure', async action => {
        await page(demoFiles);
        await click(action);
        request.mockResolvedValueOnce(Response.json({ ok: false, error: 'importSuccess' }, { status: 400 }));
        const command = action === 'Import' ? 'Import Without Credentials' : 'Download Export';
        await click(command);
        expect(button(command).disabled).toBe(false);
        expect(notifications.notifyProxy).toHaveBeenCalledExactlyOnceWith(action === 'Import' ? importFailure : exportFailure, 'error');
        await click(command);
        expect(request).toHaveBeenCalledTimes(2);
        expect(notifications.notifyProxy).toHaveBeenCalledTimes(action === 'Import' ? 2 : 1);
    });

    it.each(['read', 'import', 'export'])('ignores late %s after access is lost and restored', async operation => {
        const read = Promise.withResolvers<string>();
        const response = Promise.withResolvers<Response>();
        const download = vi.fn(demoFiles.download);
        await page({ ...demoFiles, download, ...(operation === 'read' && { sample: () => read.promise }) });
        request.mockReturnValueOnce(response.promise);
        if (operation === 'export') {
            await click('Export');
            await click('Download Export');
        } else {
            await click('Import');
            if (operation === 'import') {
                await enter(password(), 'discarded');
                await click('Decrypt & Import');
            }
        }
        await act(() => proxyStore.publish({ error: 'proxyOwnerRequired' }));
        expect(host.textContent).toContain('proxyOwnerRequired');
        await act(() => backend.show());
        await act(async () => {
            read.resolve(plain);
            response.resolve(Response.json({ ok: true, ...demoState(), exportData: initialConfig }));
        });
        expect(request).toHaveBeenCalledTimes(operation === 'read' ? 0 : 1);
        expect(download).not.toHaveBeenCalled();
        expect(host.querySelector('input[type=password]')).toBeNull();
        expect(notifications.notifyProxy).not.toHaveBeenCalled();
    });
});
