import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { testTempDir } from '../../test-temp.ts';
import { createProviderProxyController } from '../src/host/services/controller.ts';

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
