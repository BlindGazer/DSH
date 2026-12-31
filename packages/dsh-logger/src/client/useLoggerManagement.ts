import { useEffect, useRef, useState } from 'react';
import type { LoggerConfig } from '../shared/index.ts';
import { LoggerConfigSchema, type LoggerPathPreview, type LoggerSettingsRemote, type LoggerSettingsSnapshot } from '../shared/remote.ts';
import { useDshLogger } from './context.tsx';
import { reportFailure, warnAboutCleanup } from './loggerFeedback.ts';
import { matchesLoggerDirectory } from './matchesLoggerDirectory.ts';
import { InvalidLoggerResponse } from './remote.ts';
import { sameSettings } from './settingsComparison.ts';
import { useLoggerFocus } from './useLoggerFocus.ts';

// При возврате на страницу ждём только текущую запись той же регистрации.
// Результат обрабатывает инициатор, новый редактор читает актуальный снимок.
const writes = new WeakMap<LoggerSettingsRemote, Promise<LoggerSettingsSnapshot>>();

interface FailedDraft {
    readonly snapshot: LoggerSettingsSnapshot;
    readonly config: LoggerConfig;
    readonly limits: Readonly<Record<string, string>>;
    readonly rejectedPath: boolean;
}

// Только отклонённая запись переживает уход со страницы. Не переносим просмотр и разрешение на очистку.
const failedDrafts = new WeakMap<LoggerSettingsRemote, FailedDraft>();

export function useLoggerManagement(remote: LoggerSettingsRemote) {
    const logger = useDshLogger();
    const [snapshot, setSnapshot] = useState<LoggerSettingsSnapshot>();
    const [config, setConfig] = useState<LoggerConfig>();
    const [limits, setLimits] = useState<FailedDraft['limits']>({});
    const [busy, setBusy] = useState(false);
    const [reloadVersion, setReloadVersion] = useState(0);
    const [loadedVersion, setLoadedVersion] = useState(0);
    const [status, setStatus] = useState<'loading' | 'ready' | 'saved' | 'reloaded' | 'error'>('loading');
    const [preview, setPreview] = useState<LoggerPathPreview>();
    const [previewDraft, setPreviewDraft] = useState('');
    const [previewStatus, setPreviewStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
    const previewSequence = useRef(0);
    const mounted = useRef(true);
    const { sectionRef, restoreFocusRef } = useLoggerFocus(busy || status === 'loading');
    const invalidatePreview = (): void => {
        previewSequence.current += 1;
        setPreview(undefined);
        setPreviewStatus('idle');
    };
    const reload = (): void => {
        if (writes.has(remote) || status === 'loading') return;
        restoreFocusRef.current = 'reload';
        invalidatePreview();
        setStatus('loading');
        setReloadVersion(value => value + 1);
    };
    const updateConfig = (value: LoggerConfig, nextLimits = limits): void => {
        if (writes.has(remote) || status === 'loading') return;
        // Изменение порога или правил отменяет просмотр, но не исправляет отклонённый путь.
        const rejectedPath = previewStatus === 'error' && previewDraft === (value.path ?? '');
        if (!rejectedPath) invalidatePreview();
        if (snapshot && failedDrafts.has(remote)) {
            if ((snapshot.config.path ?? '') === (value.path ?? '').trim() && sameSettings(value, snapshot.config))
                failedDrafts.delete(remote);
            else failedDrafts.set(remote, { snapshot, config: value, limits: nextLimits, rejectedPath });
        }
        setLimits(nextLimits);
        setConfig(value);
        setStatus('ready');
    };
    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
            previewSequence.current += 1;
        };
    }, []);
    useEffect(() => {
        let active = true;
        const load = async () => {
            const pending = writes.get(remote);
            if (pending) await pending.catch(() => undefined);
            if (!active) return;
            const failed = failedDrafts.get(remote);
            if (failed && !reloadVersion) {
                // Для повтора нужен именно исходный expectedConfig: чужие правки нельзя молча перезаписать.
                setSnapshot(failed.snapshot);
                setConfig(failed.config);
                setLimits(failed.limits);
                setStatus('error');
                if (failed.rejectedPath) {
                    setPreviewDraft(failed.config.path ?? '');
                    setPreviewStatus('error');
                }
                return;
            }
            try {
                const value = await remote.read();
                if (!active) return;
                failedDrafts.delete(remote);
                setSnapshot(value);
                setLoadedVersion(reloadVersion);
                setConfig(value.config);
                setLimits({});
                setStatus(reloadVersion > 0 ? 'reloaded' : 'ready');
            } catch (error) {
                if (!active) return;
                reportFailure(logger, 'read', error instanceof Error ? error : undefined);
                setStatus('error');
            }
        };
        void load();
        return () => {
            active = false;
        };
    }, [remote, reloadVersion, logger]);
    const previewPath = async (path: string): Promise<void> => {
        if (!snapshot || writes.has(remote) || status === 'loading') return;
        const sequence = ++previewSequence.current;
        setPreviewDraft(path);
        setPreview(undefined);
        setPreviewStatus('loading');
        try {
            const result = await remote.previewPath({ path });
            if (!mounted.current || sequence !== previewSequence.current) return;
            if (!matchesLoggerDirectory(path, result.path, snapshot.resolvedPath))
                throw new InvalidLoggerResponse('Unexpected logger directory');
            setPreview(result);
            setPreviewStatus('ready');
        } catch (error) {
            if (!mounted.current || sequence !== previewSequence.current) return;
            const rejectedPath = reportFailure(logger, 'previewPath', error instanceof Error ? error : undefined);
            setPreviewStatus(rejectedPath ? 'error' : 'idle');
        }
    };
    const save = async (next: LoggerConfig): Promise<void> => {
        if (!snapshot || writes.has(remote) || status === 'loading') return;
        const pathChanged = next.path !== snapshot.config.path;
        if (pathChanged && (previewStatus !== 'ready' || previewDraft !== (next.path ?? '') || !preview)) return;
        restoreFocusRef.current = 'save';
        invalidatePreview();
        setBusy(true);
        try {
            const submitted = LoggerConfigSchema.parse(next);
            const pending = remote.save({
                config: submitted,
                expectedConfig: snapshot.config,
                confirmPathChange: pathChanged,
                ...(pathChanged && preview ? { cleanupPaths: preview.deleted } : {})
            });
            writes.set(remote, pending);
            const value = await pending;
            if (
                !sameSettings(submitted, value.config) ||
                value.config.path !== (submitted.path?.trim() || undefined) ||
                value.resolvedPath !== (pathChanged ? preview?.path : snapshot.resolvedPath)
            ) {
                throw new InvalidLoggerResponse('Unconfirmed logger settings');
            }
            failedDrafts.delete(remote);
            if (mounted.current) {
                setSnapshot(value);
                setConfig(value.config);
                setStatus('saved');
            }
            // Результат записи, особенно предупреждение об очистке, нужен и после ухода со страницы.
            if (value.cleanupWarning) warnAboutCleanup();
        } catch (error) {
            const rejectedPath = reportFailure(logger, 'save', error instanceof Error ? error : undefined);
            failedDrafts.set(remote, { snapshot, config: next, limits, rejectedPath });
            if (!mounted.current) return;
            if (rejectedPath) {
                setPreviewDraft(next.path ?? '');
                setPreviewStatus('error');
            }
            setStatus('error');
        } finally {
            writes.delete(remote);
            if (mounted.current) setBusy(false);
        }
    };
    return {
        sectionRef,
        config,
        limits,
        snapshot,
        busy,
        status,
        setConfig: updateConfig,
        save,
        reload,
        reloadVersion: loadedVersion,
        preview,
        previewDraft,
        previewStatus,
        invalidatePreview,
        previewPath
    };
}
