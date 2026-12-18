import { describe, expect, it } from 'vitest';
import { normalizeProxyConfig } from '../src/host/services/configNormalizer.ts';
import { compileRoutingTable } from '../src/host/services/providerRouting.ts';
import { extractHost, resolveProviderHosts, sanitizeHostInput } from '../src/shared/utils/hostUtils.ts';

describe('proxy host normalization', () => {
    it.each([
        ['socks5://10.20.30.40:1080', '10.20.30.40'],
        ['  127.0.0.1  ', '127.0.0.1']
    ])('extracts the proxy host from %s', (input, host) => {
        expect(sanitizeHostInput(input)).toBe(host);
    });

    it('resolves the built-in Google and official DeepSeek hosts', () => {
        expect(extractHost('https://generativelanguage.googleapis.com/v1beta')).toBe('generativelanguage.googleapis.com');
        expect(resolveProviderHosts('google')).toEqual(['generativelanguage.googleapis.com']);
        expect(resolveProviderHosts('deepseek-official')).toEqual(['api.deepseek.com']);
    });
});

describe('shared provider host', () => {
    const providers = ['deepseek-account', 'deepseek-official'].map(id => ({ id, name: id, hosts: resolveProviderHosts(id) }));
    const profile = {
        id: 'proxy',
        name: 'Proxy',
        host: 'http://proxy.test:3128/path',
        port: 3128,
        auth: { enabled: true, username: 'fixture-user', password: 'fixture-pass' },
        ignoreSslErrors: true
    };

    it('resets a deleted profile to Direct and reports the conflict with the active proxy', () => {
        const config = normalizeProxyConfig({
            profiles: [profile],
            providerBindings: { 'deepseek-account': profile.id, 'deepseek-official': 'deleted' }
        });
        const { routes, conflicts } = compileRoutingTable(providers, config);

        expect(config.profiles[0]?.host).toBe('proxy.test');
        expect(config.providerBindings['deepseek-official']).toBeNull();
        expect(routes).toEqual({ 'api.deepseek.com': profile.id });
        expect(conflicts).toMatchObject([{ host: 'api.deepseek.com', appliedProfileId: profile.id }]);
    });

    it('does not report a conflict for different profile IDs with equivalent settings', () => {
        const config = normalizeProxyConfig({
            profiles: [profile, { ...profile, id: 'copy', name: 'Copy', host: 'proxy.test' }],
            providerBindings: { 'deepseek-account': profile.id, 'deepseek-official': 'copy' }
        });

        expect(compileRoutingTable(providers, config).conflicts).toEqual([]);
    });
});
