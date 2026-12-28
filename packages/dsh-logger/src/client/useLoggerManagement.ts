import { type NotificationInput, publishNotification } from '@kalex/dsh-core';
import { createClientLogger, type DshLogger } from '@kalex/dsh-logger-core';
import { useEffect, useRef, useState } from 'react';
import { type LoggerTextKey, loggerDictionaries } from '../shared/constants/localizations/logger.ts';
import { type LoggerFailureKind, loggerFailureKind } from '../shared/failure.ts';
import type { LoggerConfig } from '../shared/index.ts';
import { LoggerConfigSchema, type LoggerPathPreview, type LoggerSettingsRemote, type LoggerSettingsSnapshot } from '../shared/remote.ts';
import { useDshLogger } from './context.tsx';
import { useLoggerFocus } from './useLoggerFocus.ts';

function notify(severity: NotificationInput['severity'], message: LoggerTextKey): void {
    const title = severity === 'success' ? 'successTitle' : severity === 'warning' ? 'warningTitle' : 'errorTitle';
    publishNotification({
        source: 'Logger',
        severity,
        title: locale => loggerDictionaries[locale][title],
        message: locale => loggerDictionaries[locale][message]
    });
}

function reportFailure(logger: DshLogger, operation: keyof LoggerSettingsRemote, error: Error | undefined): LoggerFailureKind {
    const kind = loggerFailureKind(error);
    // Ни в один канал не передаём ответ сервера, содержимое настроек или пути пользователя.
    createClientLogger({ sink: (level, message) => console[level](message) }, logger).error(`dsh-logger: ${operation} failed (${kind})`, {
        event: 'logger_settings',
        operation,
        errorCode: kind
    });
    return kind;
}

function failureText(kind: LoggerFailureKind, fallback: LoggerTextKey): LoggerTextKey {
    if (kind === 'conflict') return 'errorConflict';
    if (kind === 'invalid') return 'errorInvalid';
    if (kind === 'unavailable') return 'errorUnavailable';
    return fallback;
}

export function useLoggerManagement(remote: LoggerSettingsRemote) {
    const logger = useDshLogger();
    const [snapshot, setSnapshot] = useState<LoggerSettingsSnapshot>();
    const [config, setConfig] = useState<LoggerConfig>();
    const [busy, setBusy] = useState(false);
    const [reloadVersion, setReloadVersion] = useState(0);
    const [loadedVersion, setLoadedVersion] = useState(0);
    const [status, setStatus] = useState<'loading' | 'ready' | 'saved' | 'error'>('loading');
    const [preview, setPreview] = useState<LoggerPathPreview>();
    const [previewDraft, setPreviewDraft] = useState('');
    const [previewStatus, setPreviewStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
    const previewSequence = useRef(0);
    const mounted = useRef(true);
    const saving = useRef(false);
    const { sectionRef, restoreFocusRef } = useLoggerFocus(busy || status === 'loading');
    const invalidatePreview = (): void => {
        previewSequence.current += 1;
        setPreview(undefined);
        setPreviewStatus('idle');
    };
    const reload = (): void => {
        if (saving.current || status === 'loading') return;
        restoreFocusRef.current = 'reload';
        invalidatePreview();
        setStatus('loading');
        setReloadVersion(value => value + 1);
    };
    const updateConfig = (value: LoggerConfig): void => {
        // Изменение порога или правил отменяет просмотр, но не исправляет отклонённый путь.
        if (previewStatus !== 'error') invalidatePreview();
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
        void remote
            .read()
            .then(value => {
                if (!active) return;
                setSnapshot(value);
                setLoadedVersion(reloadVersion);
                setConfig(value.config);
                setStatus('ready');
                if (reloadVersion > 0) notify('success', 'reloaded');
            })
            .catch(error => {
                if (!active) return;
                const kind = reportFailure(logger, 'read', error instanceof Error ? error : undefined);
                notify('error', failureText(kind, 'errorRead'));
                setStatus('error');
            });
        return () => {
            active = false;
        };
    }, [remote, reloadVersion, logger]);
    const previewPath = async (path: string): Promise<void> => {
        const sequence = ++previewSequence.current;
        setPreviewDraft(path);
        setPreview(undefined);
        setPreviewStatus('loading');
        try {
            const result = await remote.previewPath({ path });
            if (!mounted.current || sequence !== previewSequence.current) return;
            setPreview(result);
            setPreviewStatus('ready');
        } catch (error) {
            if (!mounted.current || sequence !== previewSequence.current) return;
            const kind = reportFailure(logger, 'previewPath', error instanceof Error ? error : undefined);
            if (kind === 'invalid') {
                setPreviewStatus('error');
            } else {
                setPreviewStatus('idle');
                notify('error', failureText(kind, 'errorPreview'));
            }
        }
    };
    const save = async (next: LoggerConfig): Promise<void> => {
        if (!snapshot || saving.current || status === 'loading') return;
        const pathChanged = next.path !== snapshot.config.path;
        if (pathChanged && (previewStatus !== 'ready' || previewDraft !== (next.path ?? '') || !preview)) return;
        saving.current = true;
        restoreFocusRef.current = 'save';
        setBusy(true);
        try {
            const value = await remote.save({
                config: LoggerConfigSchema.parse(next),
                expectedConfig: snapshot.config,
                confirmPathChange: pathChanged,
                ...(pathChanged && preview ? { cleanupPaths: preview.deleted } : {})
            });
            if (mounted.current) {
                invalidatePreview();
                setSnapshot(value);
                setConfig(value.config);
                setStatus('saved');
            }
            // Результат записи, особенно предупреждение об очистке, нужен и после ухода со страницы.
            if (value.cleanupWarning) notify('warning', 'cleanupFailed');
            else notify('success', 'saved');
        } catch (error) {
            const kind = reportFailure(logger, 'save', error instanceof Error ? error : undefined);
            if (mounted.current && pathChanged && kind === 'invalid') {
                setPreview(undefined);
                setPreviewStatus('error');
                return;
            }
            notify('error', failureText(kind, 'errorSave'));
            if (mounted.current) setStatus('error');
        } finally {
            saving.current = false;
            if (mounted.current) setBusy(false);
        }
    };
    return {
        sectionRef,
        config,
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
