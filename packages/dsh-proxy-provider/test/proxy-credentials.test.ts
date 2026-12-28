import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { testTempDir } from '../../test-temp.ts';
import { createProviderProxyController } from '../src/host/services/controller.ts';
import { draftFromProfile, profileFromDraft } from '../src/shared/utils/hostUtils.ts';

it('keeps a renamed draft, masked credentials, test URL and provider route after a controller restart', async ({ onTestFinished }) => {
    const dir = testTempDir();
    const paths = { storagePath: join(dir, 'restart.json'), masterKeyPath: join(dir, 'restart.key') };
    const auth = { enabled: true, username: 'fixture-user', password: 'fixture-pass' };
    const defaultTestUrl = 'https://target.example/check';
    const controller = createProviderProxyController(paths);
    try {
        const { config } = await controller.updateConfig({
            profiles: [{ id: 'local', name: 'Original', protocol: 'https', host: 'proxy.test', port: 8443, auth }]
        });
        const profile = config.profiles[0];
        if (!profile) throw new Error('Missing test profile');
        const draft = draftFromProfile(profile);
        expect(draft).toMatchObject({ username: '', password: '', usernameMask: 'f*****r' });
        await controller.updateConfig({ defaultTestUrl, profiles: [profileFromDraft({ ...draft, name: 'Renamed' })] });
        await controller.bindProvider('google', draft.id);
    } finally {
        await controller.dispose();
    }
    const restored = createProviderProxyController(paths);
    onTestFinished(() => restored.dispose());
    const { config, routes } = await restored.refreshRouting();
    expect(config).toMatchObject({
        defaultTestUrl,
        providerBindings: { google: 'local' },
        profiles: [{ name: 'Renamed', auth: { enabled: true, hasCredentials: true, usernameMask: 'f*****r' } }]
    });
    expect(routes['generativelanguage.googleapis.com']).toBe('local');
    expect(restored.resolveProfileForUrl('https://generativelanguage.googleapis.com/v1beta')?.auth).toEqual(auth);
});

it('stores encrypted credentials and keeps them when importing a renamed profile without secrets', async ({ onTestFinished }) => {
    const storagePath = join(testTempDir(), 'proxy.json');
    const controller = createProviderProxyController({ storagePath, masterKeyPath: join(testTempDir(), 'master.key') });
    onTestFinished(() => controller.dispose());
    const auth = { enabled: true, username: 'fixture-user', password: 'fixture-pass' };
    const profile = { id: 'proxy', name: 'Proxy', protocol: 'socks5', host: 'proxy.test', port: 1080, auth };

    const snapshot = await controller.updateConfig({ profiles: [profile], providerBindings: { google: profile.id } });
    const disk = readFileSync(storagePath, 'utf8');
    expect(disk).toContain('"cipher"');
    expect(disk).not.toContain(auth.username);
    expect(disk).not.toContain(auth.password);
    const masked = { enabled: true, hasCredentials: true, usernameMask: expect.any(String) };
    expect(snapshot.config.profiles[0]?.auth).toStrictEqual(masked);

    const exported = controller.exportConfig({ includeCredentials: false });
    expect(exported.version).toBe(1);
    expect(exported.profiles).toHaveLength(1);
    expect(exported.profiles[0]?.auth).toStrictEqual(masked);
    const imported = await controller.importConfig({
        ...exported,
        profiles: exported.profiles.map(item => ({ ...item, name: 'Imported' }))
    });
    expect(imported.config.profiles[0]?.name).toBe('Imported');
    expect(controller.resolveProfileForUrl('https://generativelanguage.googleapis.com/v1beta')?.auth).toEqual(auth);
});
