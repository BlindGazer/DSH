import { describe, expect, it, vi } from 'vitest';
import { apply, type LoggerClientContext } from '../src/client/index.tsx';
import { createLoggerRemote, type LoggerWireRemote } from '../src/client/remote.ts';
import { LoggerConfigSchema, TYPERT_REMOTE } from '../src/shared/remote.ts';

const getSnapshot = () => ({ active: 'en', revision: 0 });

describe('logger settings client', () => {
    const snapshot = { config: LoggerConfigSchema.parse({}), resolvedPath: 'logs', packageNames: [] };
    const wire: LoggerWireRemote = {
        read: async () => ({ ok: true, value: snapshot }),
        save: async input => ({ ok: true, value: { ...snapshot, config: input.config } }),
        previewPath: async input => ({ ok: true, value: { path: input.path, controlled: 0, unknown: 0, deleted: [], preserved: [] } })
    };
    it('uses input as the gateway argument name for parameterized endpoints', () => {
        for (const method of ['save', 'previewPath']) {
            expect(TYPERT_REMOTE.descriptors.find(row => row.method === method)?.parameters).toEqual([
                expect.objectContaining({ name: 'input', wire: 'input', source: 'json' })
            ]);
        }
    });
    it('unwraps read and save remote envelopes', async () => {
        const remote = createLoggerRemote(wire);
        expect(await remote.read()).toStrictEqual(snapshot);
        const updated = { ...snapshot.config, enabled: true };
        expect((await remote.save({ config: updated, expectedConfig: snapshot.config, confirmPathChange: false })).config).toStrictEqual(
            updated
        );
    });
    it('rejects incomplete file lists but accepts a preserved file or deletion of the directory itself', async () => {
        const request = { path: 'C:/new' };
        const value = { ...request, controlled: 1, unknown: 0, deleted: ['pkg.jsonl'], preserved: [] };
        const previewPath = vi
            .fn<LoggerWireRemote['previewPath']>()
            .mockResolvedValueOnce({ ok: true, value: { ...value, unknown: 1 } })
            .mockResolvedValueOnce({ ok: true, value: { ...value, deleted: [], preserved: ['pkg.jsonl'] } })
            .mockResolvedValueOnce({ ok: true, value: { ...value, deleted: ['pkg.jsonl', 'C:/old'] } });
        const remote = createLoggerRemote({ ...wire, previewPath });
        await expect(remote.previewPath(request)).rejects.toThrow('Incomplete logger directory preview');
        expect((await remote.previewPath(request)).preserved).toEqual(['pkg.jsonl']);
        expect((await remote.previewPath(request)).deleted).toEqual(['pkg.jsonl', 'C:/old']);
    });
    it.each([
        { config: {} },
        ...Object.keys(snapshot.config).map(field => ({ config: { ...snapshot.config, [field]: undefined } })),
        { resolvedPath: ' ' },
        { packageNames: ['pkg', 'pkg'] },
        { config: { ...snapshot.config, plugins: { missing: { enabled: true } } } },
        { cleanupWarning: '' }
    ])('requires a complete response for both read and save: %j', async patch => {
        const bad = vi.fn<LoggerWireRemote['read']>();
        const value = Object.assign({}, snapshot, patch);
        bad.mockResolvedValue({ ok: true, value });
        const remote = createLoggerRemote({ ...wire, read: bad, save: bad });
        await expect(remote.read()).rejects.toThrow('Incomplete logger settings');
        await expect(remote.save({ config: snapshot.config, expectedConfig: snapshot.config, confirmPathChange: false })).rejects.toThrow(
            'Incomplete logger settings'
        );
    });
    function client() {
        let mounted = false;
        const dispose = vi.fn(() => {
            mounted = false;
        });
        const mount = vi.fn(async () => {
            if (mounted) throw new Error('Duplicate Logger mount');
            await Promise.resolve();
            mounted = true;
            return dispose;
        });
        const get = vi.fn((key: string) => (mounted && key === 'remote:loggerSettings' ? wire : undefined));
        const effects: (() => void)[] = [];
        function track(callback: () => () => void) {
            const remove = callback();
            effects.push(remove);
            return remove;
        }
        const unregisterSlot = vi.fn();
        const register = vi.fn(() => unregisterSlot);
        const unregister = vi.fn();
        const registerDictionary = vi.fn(() => unregister);
        const context: LoggerClientContext = {
            remote: { $mount: mount },
            locale: {
                register: registerDictionary,
                bind: () => key => key,
                getLocale: getSnapshot,
                getSnapshot,
                subscribe: () => unregister
            },
            slots: { inject: (_name, callback) => track(callback), register },
            get,
            effect: track
        };
        function releaseEffects() {
            for (const remove of effects.splice(0).toReversed()) remove();
        }
        return { context, mount, get, register, unregisterSlot, registerDictionary, unregister, dispose, releaseEffects };
    }
    it('does not look up or register settings if the mount fails', async () => {
        const { context, mount, get, register, dispose } = client();
        mount.mockRejectedValueOnce(new Error('Mount failed'));
        await expect(apply(context)).rejects.toThrow('Mount failed');
        expect(get).not.toHaveBeenCalled();
        expect(register).not.toHaveBeenCalled();
        expect(dispose).not.toHaveBeenCalled();
    });
    it('releases the mounted service on lookup and registration failures', async () => {
        const { context, get, register, dispose, releaseEffects } = client();
        get.mockReturnValueOnce(undefined);
        await expect(apply(context)).rejects.toThrow('Logger remote service unavailable');
        expect(get).toHaveBeenCalledExactlyOnceWith('remote:loggerSettings');
        expect(register).not.toHaveBeenCalled();
        expect(dispose).toHaveBeenCalledOnce();

        get.mockImplementationOnce(() => {
            throw new Error('Lookup failed');
        });
        await expect(apply(context)).rejects.toThrow('Lookup failed');
        expect(dispose).toHaveBeenCalledTimes(2);

        register.mockImplementationOnce(() => {
            throw new Error('Slot failed');
        });
        await expect(apply(context)).rejects.toThrow('Slot failed');
        releaseEffects();
        expect(dispose).toHaveBeenCalledTimes(3);
    });
    it('registers only the keyed bundle page and a global notification host, releasing both before remounting', async () => {
        const { context, mount, get, register, unregisterSlot, registerDictionary, unregister, dispose, releaseEffects } = client();
        for (const activation of [1, 2]) {
            const cleanup = await apply(context);
            try {
                expect(mount).toHaveBeenNthCalledWith(activation, TYPERT_REMOTE);
                expect(get).toHaveBeenCalledTimes(activation);
                expect(get).toHaveBeenLastCalledWith('remote:loggerSettings');
                expect(register).toHaveBeenCalledTimes(activation * 2);
                expect(register.mock.calls.slice(-2)).toEqual([
                    [
                        expect.objectContaining({ name: 'plugins.bundle.config', key: '@kalex/dsh-logger', locale: 'settings.logger' }),
                        expect.any(Function)
                    ],
                    [
                        expect.objectContaining({ name: 'shell.overlay', id: 'dsh-logger-notifications', locale: 'settings.logger' }),
                        expect.any(Function)
                    ]
                ]);
                expect(registerDictionary.mock.calls.slice(-2)).toEqual([
                    ['settings.logger', 'en', expect.objectContaining({ save: 'Save' })],
                    ['settings.logger', 'ru', expect.objectContaining({ save: 'Сохранить' })]
                ]);
            } finally {
                releaseEffects();
                await cleanup();
            }
            expect(unregisterSlot).toHaveBeenCalledTimes(activation * 2);
            expect(unregister).toHaveBeenCalledTimes(activation * 2);
            expect(dispose).toHaveBeenCalledTimes(activation);
        }
    });
});
