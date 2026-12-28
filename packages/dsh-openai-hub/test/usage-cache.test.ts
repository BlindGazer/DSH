import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync } from 'node:fs';
import { basename, join } from 'node:path';
import { defaultDshHome, resolveDshHome } from '@deepseek-ai/dsh-home-paths';
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import { testTempDir } from '../../test-temp.ts';
import { UsageCache } from '../src/host/usage-cache.ts';
import type { AccountSnapshot } from '../src/shared/remote.ts';

const { homedir } = vi.hoisted(() => {
    // В общем воркере хост мог загрузить UsageCache до установки шпиона resolveDshHome.
    vi.resetModules();
    return { homedir: vi.fn<() => string>() };
});
vi.mock(import('node:os'), async importOriginal => ({ ...(await importOriginal()), homedir }));
vi.mock(import('@deepseek-ai/dsh-home-paths'), { spy: true });

const summary = {
    usageLimited: false,
    usageLimits: [],
    usageCredits: '10',
    usageCreditsUnlimited: false,
    usageUpdatedAt: 1
};
const snapshot: AccountSnapshot = {
    ...summary,
    accountLabel: 'test',
    authMethod: 'browser-oauth',
    autoRefreshLimits: false,
    models: [],
    catalogStatus: 'fallback',
    catalogError: '',
    loggedIn: true,
    expiresAt: 0,
    usageStatus: 'ready',
    resetCards: [],
    resetCardsStatus: 'idle',
    usageError: ''
};

afterEach(() => {
    vi.unstubAllEnvs();
    homedir.mockReset();
});

afterAll(() => {
    vi.doUnmock('node:os');
    vi.doUnmock('@deepseek-ai/dsh-home-paths');
    vi.resetModules();
});

it('resolves the default .dsh home without touching the filesystem', () => {
    const root = defaultDshHome();
    expect(basename(root)).toBe('.dsh');
    expect(resolveDshHome(undefined, {})).toBe(root);
    expect(resolveDshHome(undefined, { DSH_HOME: '   ' })).toBe(root);
    vi.stubEnv('DSH_HOME', undefined);
    void new UsageCache('');
    expect(resolveDshHome).toHaveBeenLastCalledWith();
    expect(resolveDshHome).toHaveLastReturnedWith(root);
});

it('isolates profiles in the configured DSH home and never creates ~/dsh', () => {
    const home = mkdtempSync(join(testTempDir(), 'openai-hub-quota-'));
    homedir.mockReturnValue(home);
    const root = join(home, 'custom data');
    vi.stubEnv('DSH_HOME', root);
    try {
        const desktop = join(home, 'desktop');
        const other = join(home, 'other');
        mkdirSync(desktop);
        mkdirSync(other);
        const cache = new UsageCache(desktop);
        const otherCache = new UsageCache(other);
        expect(cache.read('test-key')).toBeUndefined();
        cache.delete('test-key');
        expect(existsSync(root)).toBe(false);

        cache.write('test-key', snapshot);

        expect(readdirSync(join(root, 'openai-hub'))).toHaveLength(1);
        expect(readdirSync(desktop)).toStrictEqual([]);
        expect(cache.read('test-key')).toStrictEqual(summary);
        expect(otherCache.read('test-key')).toBeUndefined();
        otherCache.delete('test-key');
        expect(new UsageCache(desktop).read('test-key')).toStrictEqual(summary);

        const countOnly = { ...summary, usageCredits: '', usageUpdatedAt: 0, usageResetCredits: 0 };
        cache.write('other-key', { ...snapshot, ...countOnly, resetCards: [{ id: 'never-store' }] });
        expect(new UsageCache(desktop).read('other-key')).toStrictEqual(countOnly);
        expect(otherCache.read('other-key')).toBeUndefined();
        expect(() => cache.write('other-key', { ...snapshot, ...countOnly, usageResetCredits: -1 })).toThrow();
        expect(() => cache.write('other-key', { ...snapshot, usageUpdatedAt: 0 })).toThrow();
        cache.delete('test-key');
        expect(cache.read('other-key')).toStrictEqual(countOnly);
        cache.delete('other-key');
        expect(readdirSync(join(root, 'openai-hub'))).toStrictEqual([]);
        expect(existsSync(join(home, 'dsh'))).toBe(false);
    } finally {
        rmSync(home, { recursive: true, force: true });
    }
});

it('refuses a cache directory redirected outside the DSH home after a successful write', () => {
    const home = mkdtempSync(join(testTempDir(), 'openai-hub-link-'));
    homedir.mockReturnValue(home);
    const root = join(home, '.dsh');
    vi.stubEnv('DSH_HOME', root);
    try {
        const cache = new UsageCache(home);
        cache.write('test-key', snapshot);
        const directory = join(root, 'openai-hub');
        const outside = join(home, 'outside');
        const [file] = readdirSync(directory);
        if (!file) throw new Error('Missing cache file');
        const original = readFileSync(join(directory, file), 'utf8');
        renameSync(directory, outside);
        symlinkSync(outside, directory, process.platform === 'win32' ? 'junction' : 'dir');

        expect(cache.read('test-key')).toBeUndefined();
        expect(() => cache.write('test-key', { ...snapshot, usageCredits: '9' })).toThrow('Invalid OpenAI Hub cache directory');
        expect(() => cache.delete('test-key')).toThrow('Invalid OpenAI Hub cache directory');
        expect(readdirSync(outside)).toStrictEqual([file]);
        expect(readFileSync(join(outside, file), 'utf8')).toBe(original);
    } finally {
        rmSync(home, { recursive: true, force: true });
    }
});
