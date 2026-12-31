// @vitest-environment jsdom
import { posix, win32 } from 'node:path';
import { RemoteError } from '@deepseek-ai/dsh-typert-protocol';
import * as core from '@kalex/dsh-core';
import { NotificationHost } from '@kalex/dsh-core';
import type { DshLogger } from '@kalex/dsh-logger-core';
import { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DshLoggerProvider } from '../src/client/context.tsx';
import { useLoggerManagement } from '../src/client/useLoggerManagement.ts';
import { loggerDictionaries } from '../src/shared/constants/localizations/logger.ts';
import {
    LoggerConfigSchema,
    type LoggerPathPreview,
    type LoggerSettingsRemote,
    type LoggerSettingsSnapshot
} from '../src/shared/remote.ts';
import { dismissNotifications } from './dismissNotifications.ts';

interface Deferred<T> {
    readonly promise: Promise<T>;
    resolve(value: T): void;
    reject(error: Error): void;
}
function rejectUninitialized(error: Error): void {
    throw error;
}
function deferred<T>(): Deferred<T> {
    let resolveValue = (_value: T): void => {
        throw new Error('Deferred is not initialized');
    };
    let rejectValue = rejectUninitialized;
    const promise = new Promise<T>((resolve, reject) => {
        resolveValue = resolve;
        rejectValue = reject;
    });
    return { promise, resolve: resolveValue, reject: rejectValue };
}
function snapshot(resolvedPath = 'C:/old-logs'): LoggerSettingsSnapshot {
    return { config: LoggerConfigSchema.parse({ path: resolvedPath }), resolvedPath, packageNames: [] };
}
function remoteStub() {
    return {
        read: vi.fn<LoggerSettingsRemote['read']>().mockResolvedValue(snapshot()),
        save: vi.fn<LoggerSettingsRemote['save']>().mockResolvedValue(snapshot()),
        previewPath: vi
            .fn<LoggerSettingsRemote['previewPath']>()
            .mockResolvedValue({ path: 'C:/new-logs', controlled: 2, unknown: 1, deleted: [], preserved: [] })
    };
}
interface HarnessProps {
    readonly remote: LoggerSettingsRemote;
    readonly onState: (state: ReturnType<typeof useLoggerManagement>) => void;
}
function Harness({ remote, onState }: HarnessProps): React.JSX.Element {
    const state = useLoggerManagement(remote);
    onState(state);
    return <output>{state.status}</output>;
}
let root: Root | undefined;
function renderHook(remote: LoggerSettingsRemote, record = vi.fn<DshLogger['record']>()): () => ReturnType<typeof useLoggerManagement> {
    let current: ReturnType<typeof useLoggerManagement> | undefined;
    const host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    act(() => {
        root?.render(
            <>
                <NotificationHost locale="ru" theme="dark" />
                <DshLoggerProvider packageName="@kalex/dsh-logger" service={{ getLogger: () => ({ record }) }}>
                    <Harness
                        remote={remote}
                        onState={state => {
                            current = state;
                        }}
                    />
                </DshLoggerProvider>
            </>
        );
    });
    return () => {
        if (!current) throw new Error('Hook did not render');
        return current;
    };
}
beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
});
afterEach(() => {
    dismissNotifications();
    act(() => {
        root?.unmount();
    });
    root = undefined;
    document.body.replaceChildren();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

describe('useLoggerManagement', () => {
    it('starts loading, reads the snapshot and reloads settings', async () => {
        const publish = vi.spyOn(core, 'publishNotification');
        const remote = remoteStub();
        const first = deferred<LoggerSettingsSnapshot>();
        remote.read.mockReturnValueOnce(first.promise);
        const state = renderHook(remote);
        expect(state().status).toBe('loading');
        expect(state().config).toBeUndefined();
        await act(async () => {
            first.resolve(snapshot());
        });
        expect(state().status).toBe('ready');
        expect(state().config).toStrictEqual(snapshot().config);
        await act(async () => {
            state().reload();
        });
        expect(remote.read).toHaveBeenCalledTimes(2);
        expect(state().reloadVersion).toBe(1);
        expect(state().status).toBe('reloaded');
        expect(publish).not.toHaveBeenCalled();
    });

    it('reports a localized read error without logging raw error details', async () => {
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const remote = remoteStub();
        remote.read.mockRejectedValueOnce(new Error('synthetic-sensitive-read-detail'));
        const record = vi.fn<DshLogger['record']>();
        const state = renderHook(remote, record);
        await act(async () => undefined);
        expect(state().status).toBe('error');
        expect(document.querySelector('aside[data-severity="error"] p')?.textContent).toBe(
            `${loggerDictionaries.ru.errorRead} ${loggerDictionaries.ru.errorInternal}`
        );
        expect(document.body.textContent).not.toContain('synthetic-sensitive-read-detail');
        expect(consoleError).toHaveBeenCalledExactlyOnceWith('dsh-logger: read failed (internal)');
        expect(record).toHaveBeenCalledExactlyOnceWith({
            level: 'error',
            event: 'logger_settings',
            data: { event: 'logger_settings', operation: 'read', errorCode: 'internal' }
        });
        expect(JSON.stringify(consoleError.mock.calls)).not.toContain('synthetic-sensitive-read-detail');
        await act(async () => {
            state().reload();
        });
        expect(state().status).toBe('reloaded');
    });

    it('ignores an older successful path preview', async () => {
        const remote = remoteStub();
        const first = deferred<LoggerPathPreview>();
        const second = deferred<LoggerPathPreview>();
        remote.previewPath.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
        const state = renderHook(remote);
        await act(async () => undefined);
        let firstRequest: Promise<void> = Promise.resolve();
        let secondRequest: Promise<void> = Promise.resolve();
        act(() => {
            firstRequest = state().previewPath('C:/first');
        });
        act(() => {
            secondRequest = state().previewPath('C:/second');
        });
        expect(state().previewStatus).toBe('loading');
        await act(async () => {
            second.resolve({ path: 'C:/second', controlled: 3, unknown: 1, deleted: [], preserved: [] });
            await secondRequest;
        });
        await act(async () => {
            first.resolve({ path: 'C:/first', controlled: 9, unknown: 0, deleted: [], preserved: [] });
            await firstRequest;
        });
        expect(state().previewDraft).toBe('C:/second');
        expect(state().previewStatus).toBe('ready');
        expect(state().preview).toStrictEqual({ path: 'C:/second', controlled: 3, unknown: 1, deleted: [], preserved: [] });
    });

    it('ignores stale preview errors and safely reports the current preview failure', async () => {
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const remote = remoteStub();
        const old = deferred<LoggerPathPreview>();
        remote.previewPath.mockReturnValueOnce(old.promise);
        const record = vi.fn<DshLogger['record']>();
        const state = renderHook(remote, record);
        await act(async () => undefined);
        let oldRequest: Promise<void> = Promise.resolve();
        act(() => {
            oldRequest = state().previewPath('C:/old-draft');
        });
        await act(async () => {
            await state().previewPath('C:/new-logs');
        });
        await act(async () => {
            old.reject(new Error('synthetic-sensitive-stale-detail'));
            await oldRequest;
        });
        expect(state().previewStatus).toBe('ready');
        expect(consoleError).not.toHaveBeenCalled();
        expect(record).not.toHaveBeenCalled();
        remote.previewPath.mockRejectedValueOnce(new Error('synthetic-sensitive-preview-detail'));
        await act(async () => {
            await state().previewPath('C:/invalid');
        });
        expect(state().previewStatus).toBe('idle');
        expect(document.querySelector('aside[data-severity="error"] p')?.textContent).toBe(
            `${loggerDictionaries.ru.errorPreview} ${loggerDictionaries.ru.errorInternal}`
        );
        expect(state().preview).toBeUndefined();
        expect(consoleError).toHaveBeenCalledExactlyOnceWith('dsh-logger: previewPath failed (internal)');
        expect(record).toHaveBeenCalledExactlyOnceWith({
            level: 'error',
            event: 'logger_settings',
            data: { event: 'logger_settings', operation: 'previewPath', errorCode: 'internal' }
        });
    });

    it('discards an unavailable preview after an edit and handles a rejected path locally', async () => {
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const remote = remoteStub();
        const pending = deferred<LoggerPathPreview>();
        remote.previewPath
            .mockReturnValueOnce(pending.promise)
            .mockRejectedValueOnce(new Error('dsh-logger: previewPath failed (invalid)'));
        const state = renderHook(remote);
        await act(async () => undefined);
        await act(async () => {
            const request = state().previewPath('C:/new');
            state().invalidatePreview();
            pending.reject(new Error('demo failure (unavailable)'));
            await request;
        });
        expect(consoleError).not.toHaveBeenCalled();
        await act(async () => state().previewPath('relative'));
        expect(state().previewStatus).toBe('error');
        expect(document.querySelector('aside')).toBeNull();
        expect(consoleError).toHaveBeenCalledExactlyOnceWith('dsh-logger: previewPath failed (invalid)');
    });

    it('invalidates in-flight path previews when reloading', async () => {
        const remote = remoteStub();
        const pending = deferred<LoggerPathPreview>();
        remote.previewPath.mockReturnValueOnce(pending.promise);
        const state = renderHook(remote);
        await act(async () => undefined);
        let request: Promise<void> = Promise.resolve();
        act(() => {
            request = state().previewPath('C:/discarded');
        });
        await act(async () => {
            state().reload();
        });
        await act(async () => {
            pending.resolve({ path: 'C:/discarded', controlled: 1, unknown: 0, deleted: [], preserved: [] });
            await request;
        });
        expect(state().status).toBe('reloaded');
        expect(state().previewStatus).toBe('idle');
        expect(state().preview).toBeUndefined();
    });

    it.each([
        ['D:/logs', 'C:/other'],
        ['C:/logs', 'C:/logs-elsewhere'],
        ['//srv/share/logs', '\\\\other\\share\\logs'],
        ['//srv/share/logs', win32.resolve('//srv/other/work', '/logs'), '\\\\srv\\share\\profile'],
        ['/logs', win32.resolve('//srv/share/work', '/other'), '\\\\srv\\share\\profile'],
        ['D:/logs', win32.resolve('//srv/share/work', '/logs'), '\\\\srv\\share\\profile'],
        ['/var/Logs', '/var/logs', '/tmp/old'],
        ['/var/a\\b', '/var/a/b', '/tmp/old'],
        ['/var/logs', 'D:\\var\\logs', '/tmp/old'],
        ['//srv/share/logs', '/srv/share/logs'],
        ['//srv/share/logs', 'C:/srv/share/logs'],
        ['//srv/share/logs', '\\\\srv\\share\\logs', '/tmp/old'],
        ['', 'D:/profile/dsh-logger', '/tmp/old'],
        ['', '/home/user/dsh-logger'],
        ['relative', 'relative'],
        ['', 'D:/other']
    ])('rejects a preview for the wrong directory before confirmation (%s, %s)', async (path, returned, resolvedPath = 'C:/old-logs') => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const remote = remoteStub();
        remote.read.mockResolvedValue(snapshot(resolvedPath));
        remote.previewPath.mockResolvedValue({ path: returned, controlled: 0, unknown: 0, deleted: [], preserved: [] });
        const state = renderHook(remote);
        await act(async () => undefined);
        await act(async () => state().previewPath(path));
        expect(state().previewStatus).toBe('idle');
        expect(state().preview).toBeUndefined();
        expect(document.querySelector('aside p')?.textContent).toBe(
            `${loggerDictionaries.ru.errorPreview} ${loggerDictionaries.ru.errorResponse}`
        );
        await act(async () => state().save({ ...snapshot().config, path }));
        expect(remote.save).not.toHaveBeenCalled();
    });

    it.each([
        ['C:/one/../logs/.', 'C:\\logs'],
        ['//srv/share/one/../logs', '\\\\srv\\share\\logs'],
        ['/var/log//../logs/.', posix.resolve('/profile', '/var/log//../logs/.'), '/tmp/old'],
        ['//srv/share/logs', posix.resolve('/profile', '//srv/share/logs'), '/tmp/old'],
        ['/var/a\\b', posix.resolve('/profile', '/var/a\\b'), '/tmp/old'],
        ...[
            '//srv//share/logs',
            '//srv///share/../../logs',
            '//srv',
            '///srv/share',
            '\\logs',
            '//srv/share',
            '//srv/share/..',
            'D:/one\\two/../logs'
        ].map(path => [path, win32.resolve('C:/profile', path), '\\\\srv\\old\\logs']),
        ...['/logs', '\\logs', '/old/../logs', '/', '/../..', '//srv', '///srv/share/logs', '//srv//share/old/../logs'].map(path => [
            path,
            win32.resolve('//server/share/work', path),
            win32.resolve('//server/share/profile/dsh-logger')
        ]),
        ['/logs', win32.resolve('//server/share/work', '/logs'), 'C:/old-logs'],
        ['/logs', 'D:\\logs'],
        ['', 'C:\\profile\\dsh-logger'],
        ['', '/var/profile/dsh-logger', '/tmp/old']
    ])('accepts a normalized preview (%s, %s)', async (path, returned, resolvedPath = 'C:/old-logs') => {
        const remote = remoteStub();
        remote.read.mockResolvedValue(snapshot(resolvedPath));
        remote.previewPath.mockResolvedValue({ path: returned, controlled: 0, unknown: 0, deleted: [], preserved: [] });
        const state = renderHook(remote);
        await act(async () => undefined);
        await act(async () => state().previewPath(path));
        expect(state().previewStatus).toBe('ready');
        expect(state().preview?.path).toBe(returned);
    });

    it('blocks path saves until a ready preview matches the exact draft', async () => {
        const remote = remoteStub();
        const pending = deferred<LoggerPathPreview>();
        remote.previewPath.mockReturnValueOnce(pending.promise);
        const state = renderHook(remote);
        await act(async () => undefined);
        const next = { ...snapshot().config, path: 'C:/new-logs' };
        await act(async () => {
            await state().save(next);
        });
        expect(remote.save).not.toHaveBeenCalled();
        let request: Promise<void> = Promise.resolve();
        act(() => {
            request = state().previewPath(next.path);
        });
        await act(async () => {
            await state().save(next);
        });
        expect(remote.save).not.toHaveBeenCalled();
        await act(async () => {
            pending.resolve({ path: next.path, controlled: 2, unknown: 1, deleted: [], preserved: [] });
            await request;
        });
        await act(async () => {
            await state().save({ ...next, path: 'C:/different' });
        });
        expect(remote.save).not.toHaveBeenCalled();
        remote.save.mockResolvedValueOnce({ ...snapshot(), config: next, resolvedPath: next.path });
        await act(async () => {
            await state().save(next);
        });
        expect(remote.save).toHaveBeenCalledExactlyOnceWith({
            config: next,
            expectedConfig: snapshot().config,
            confirmPathChange: true,
            cleanupPaths: []
        });
        expect(state().status).toBe('saved');
        expect(state().config).toStrictEqual(next);
        expect(state().busy).toBe(false);
    });

    it.each(['limit', 'path', 'resolved', 'rules', 'plugin'])(
        'rejects a different %s in a successful envelope and consumes the preview',
        async field => {
            const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
            const publish = vi.spyOn(core, 'publishNotification');
            const remote = remoteStub();
            const state = renderHook(remote);
            await act(async () => undefined);
            const next = {
                ...snapshot().config,
                path: 'C:/new-logs',
                sanitizer: { keys: ['email'] },
                plugins: { pkg: { enabled: false } }
            };
            act(() => state().setConfig({ ...next, path: snapshot().config.path }));
            const draft = state().config;
            const result = {
                ...snapshot(),
                config: structuredClone(next),
                resolvedPath: next.path,
                packageNames: ['pkg'],
                cleanupWarning: 'sensitive-detail'
            };
            if (field === 'limit') result.config.maxFileBytes = 1024;
            if (field === 'path') result.config.path = 'C:/other';
            if (field === 'resolved') result.resolvedPath = 'C:/other';
            if (field === 'rules') result.config.sanitizer.keys = [];
            if (field === 'plugin') result.config.plugins.pkg.enabled = true;
            remote.save.mockResolvedValueOnce(result);
            await act(async () => state().previewPath(next.path));
            await act(async () => state().save(next));
            expect(state().config).toBe(draft);
            expect(state().status).toBe('error');
            expect(state().snapshot).toEqual(snapshot());
            expect(state().previewStatus).toBe('idle');
            await act(async () => state().save(next));
            expect(remote.save).toHaveBeenCalledOnce();
            expect(publish).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ severity: 'error', manualDismiss: true }));
            expect(document.querySelector('aside p')?.textContent).toBe(
                `${loggerDictionaries.ru.errorSave} ${loggerDictionaries.ru.errorResponse}`
            );
            expect(log).toHaveBeenCalledExactlyOnceWith('dsh-logger: save failed (invalid_response)');
        }
    );

    it('saves the confirmed path after cancelling another draft and revalidating it', async () => {
        const remote = remoteStub();
        remote.previewPath.mockImplementation(async ({ path }) => ({ path, controlled: 2, unknown: 1, deleted: [], preserved: [] }));
        const state = renderHook(remote);
        await act(async () => undefined);
        const confirmed = { ...snapshot().config, path: 'C:/confirmed-A' };
        await act(async () => {
            await state().previewPath(confirmed.path);
        });
        act(() => {
            state().setConfig(confirmed);
        });
        await act(async () => {
            await state().previewPath('C:/cancelled-B');
        });
        await act(async () => {
            await state().save(confirmed);
        });
        expect(remote.save).not.toHaveBeenCalled();
        await act(async () => {
            await state().previewPath(confirmed.path);
        });
        remote.save.mockResolvedValueOnce({ ...snapshot(), config: confirmed, resolvedPath: confirmed.path });
        await act(async () => {
            await state().save(confirmed);
        });
        expect(remote.previewPath.mock.calls).toStrictEqual([
            [{ path: confirmed.path }],
            [{ path: 'C:/cancelled-B' }],
            [{ path: confirmed.path }]
        ]);
        expect(remote.save).toHaveBeenCalledExactlyOnceWith({
            config: confirmed,
            expectedConfig: snapshot().config,
            confirmPathChange: true,
            cleanupPaths: []
        });
        expect(state().status).toBe('saved');
        expect(state().config?.path).toBe(confirmed.path);
    });

    it('saves ordinary settings without preview and localizes stale configuration failures', async () => {
        const publish = vi.spyOn(core, 'publishNotification');
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const remote = remoteStub();
        const record = vi.fn<DshLogger['record']>();
        const state = renderHook(remote, record);
        await act(async () => undefined);
        const next = { ...snapshot().config, enabled: true };
        remote.save.mockResolvedValueOnce({ ...snapshot(), config: next });
        await act(async () => {
            await state().save(next);
        });
        expect(state().status).toBe('saved');
        expect(publish).not.toHaveBeenCalled();
        expect(remote.save).toHaveBeenLastCalledWith({ config: next, expectedConfig: snapshot().config, confirmPathChange: false });
        remote.save.mockRejectedValueOnce(new RemoteError('gateway/bad-request', 'dsh-logger: save failed (conflict)', {}));
        await act(async () => {
            await state().save({ ...next, level: 'debug' });
        });
        expect(state().status).toBe('error');
        expect(publish).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ manualDismiss: true, source: 'Logger', severity: 'error' })
        );
        expect(document.querySelector('aside[data-severity="error"] p')?.textContent).toBe(
            `${loggerDictionaries.ru.errorSave} ${loggerDictionaries.ru.errorConflict}`
        );
        expect(state().snapshot?.config).toStrictEqual(next);
        expect(state().busy).toBe(false);
        expect(consoleError).toHaveBeenCalledExactlyOnceWith('dsh-logger: save failed (conflict)');
        expect(record).toHaveBeenCalledExactlyOnceWith({
            level: 'error',
            event: 'logger_settings',
            data: { event: 'logger_settings', operation: 'save', errorCode: 'conflict' }
        });
    });
    it('commits the new path but reports cleanup separately without disclosing the host response', async () => {
        const publish = vi.spyOn(core, 'publishNotification');
        const remote = remoteStub();
        const state = renderHook(remote);
        await act(async () => undefined);
        const next = { ...snapshot().config, path: 'C:/new-logs' };
        remote.save.mockResolvedValueOnce({ ...snapshot(), config: next, resolvedPath: next.path, cleanupWarning: 'synthetic-detail' });
        await act(async () => state().previewPath(next.path));
        await act(async () => state().save(next));
        expect(state().status).toBe('saved');
        expect(state().snapshot?.resolvedPath).toBe(next.path);
        expect(publish).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ source: 'Logger', severity: 'warning', manualDismiss: false })
        );
        expect(document.querySelector('aside[data-severity="warning"] p')?.textContent).toBe(loggerDictionaries.ru.cleanupFailed);
        expect(document.body.textContent).not.toContain('synthetic-detail');
        expect(document.body.textContent).not.toContain('Ещё:');
    });

    it('does not replay a pending write or report a rejected path in the global queue', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const remote = remoteStub();
        const pending = deferred<LoggerSettingsSnapshot>();
        remote.save.mockReturnValueOnce(pending.promise);
        const state = renderHook(remote);
        await act(async () => undefined);
        const next = { ...snapshot().config, path: 'C:/new-logs' };
        await act(async () => state().previewPath(next.path));
        act(() => {
            void state().save(next);
            void state().save(next);
            state().reload();
        });
        expect(state().busy).toBe(true);
        expect(remote.read).toHaveBeenCalledOnce();
        expect(remote.save).toHaveBeenCalledOnce();
        await act(async () => pending.reject(new RemoteError('gateway/bad-request', 'dsh-logger: save failed (invalid)', {})));
        expect(state().busy).toBe(false);
        expect(state().snapshot).toEqual(snapshot());
        expect(state().previewStatus).toBe('error');
        expect(document.querySelector('aside')).toBeNull();
    });

    it.each(['saved', 'cleanupFailed', 'errorInvalid'] as const)(
        'reports %s when a confirmed save settles after leaving the page',
        async outcome => {
            const publish = vi.spyOn(core, 'publishNotification');
            vi.spyOn(console, 'error').mockImplementation(() => undefined);
            const remote = remoteStub();
            const pending = deferred<LoggerSettingsSnapshot>();
            remote.save.mockReturnValueOnce(pending.promise);
            const state = renderHook(remote);
            await act(async () => undefined);
            const next = { ...snapshot().config, path: 'C:/new-logs' };
            await act(async () => state().previewPath(next.path));
            act(() => {
                void state().save(next);
            });
            act(() => root?.render(<NotificationHost locale="ru" theme="dark" />));
            expect(document.querySelector('output')).toBeNull();
            await act(async () => {
                if (outcome === 'errorInvalid') pending.reject(new Error('Logger path was rejected'));
                else
                    pending.resolve({
                        ...snapshot(),
                        config: next,
                        resolvedPath: next.path,
                        cleanupWarning: outcome === 'cleanupFailed' ? 'host-detail' : undefined
                    });
            });
            const expected = outcome === 'cleanupFailed' ? loggerDictionaries.ru.cleanupFailed : undefined;
            expect(document.querySelector('aside p')?.textContent).toBe(expected);
            expect(publish).toHaveBeenCalledTimes(expected ? 1 : 0);
            expect(document.body.textContent).not.toContain('host-detail');
            expect(remote.save).toHaveBeenCalledOnce();
        }
    );

    it.each(['success', 'warning', 'failure'])(
        'waits for the pending %s before reading on re-entry, even in strict mode',
        async outcome => {
            vi.spyOn(console, 'error').mockImplementation(() => undefined);
            const publish = vi.spyOn(core, 'publishNotification');
            const remote = remoteStub();
            const pending = deferred<LoggerSettingsSnapshot>();
            remote.save.mockReturnValueOnce(pending.promise);
            const state = renderHook(remote);
            await act(async () => undefined);
            const next = { ...snapshot().config, path: 'C:/new-logs' };
            await act(async () => state().previewPath(next.path));
            act(() => {
                void state().save(next);
            });
            const onState = vi.fn<HarnessProps['onState']>();
            for (const key of ['first', 'second']) {
                await act(async () =>
                    root?.render(
                        <>
                            <NotificationHost locale="en" theme="light" />
                            <StrictMode key={key}>
                                <Harness remote={remote} onState={onState} />
                            </StrictMode>
                        </>
                    )
                );
                expect(remote.read).toHaveBeenCalledOnce();
                expect(onState.mock.lastCall?.[0].status).toBe('loading');
                expect(onState.mock.lastCall?.[0].snapshot).toBeUndefined();
            }
            const fresh = outcome === 'failure' ? snapshot() : { ...snapshot(), config: next, resolvedPath: next.path };
            remote.read.mockResolvedValue(fresh);
            await act(async () => {
                if (outcome === 'failure') pending.reject(new Error('sensitive-detail'));
                else pending.resolve({ ...fresh, cleanupWarning: outcome === 'warning' ? 'sensitive-detail' : undefined });
            });
            expect(remote.read).toHaveBeenCalledTimes(outcome === 'failure' ? 1 : 2);
            expect(remote.save).toHaveBeenCalledOnce();
            expect(onState.mock.lastCall?.[0].snapshot).toEqual(fresh);
            expect(onState.mock.lastCall?.[0].config).toEqual(next);
            expect(onState.mock.lastCall?.[0].preview).toBeUndefined();
            expect(publish).toHaveBeenCalledTimes(outcome === 'success' ? 0 : 1);
            expect(document.body.textContent).not.toContain('sensitive-detail');
            if (outcome === 'warning') expect(document.querySelector('aside p')?.textContent).toBe(loggerDictionaries.en.cleanupFailed);
            if (outcome === 'failure') expect(document.querySelector('aside p')?.textContent).toContain(loggerDictionaries.en.errorSave);
        }
    );

    it.each([new RemoteError('gateway/bad-request', 'Unexpected response', {}), Object.assign(new Error('input'), { name: 'ZodError' })])(
        'does not classify a transport or parsing error as an invalid directory (%s)',
        async failure => {
            vi.spyOn(console, 'error').mockImplementation(() => undefined);
            const publish = vi.spyOn(core, 'publishNotification');
            const remote = remoteStub();
            remote.previewPath.mockRejectedValueOnce(failure);
            remote.save.mockRejectedValueOnce(failure);
            const state = renderHook(remote);
            await act(async () => undefined);
            const next = { ...snapshot().config, path: 'C:/new-logs' };
            await act(async () => state().previewPath(next.path));
            expect(state().previewStatus).toBe('idle');
            expect(document.querySelector('aside p')?.textContent).toContain(loggerDictionaries.ru.errorPreview);
            dismissNotifications();
            await act(async () => state().previewPath(next.path));
            await act(async () => state().save(next));
            expect(state().previewStatus).toBe('idle');
            expect(document.querySelector('aside p')?.textContent).toContain(loggerDictionaries.ru.errorSave);
            await act(async () => state().save(next));
            expect(remote.save).toHaveBeenCalledOnce();
            expect(publish).toHaveBeenCalledTimes(2);
        }
    );
});
