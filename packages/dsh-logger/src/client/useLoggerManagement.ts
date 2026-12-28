import { type NotificationInput, publishNotification } from '@kalex/dsh-core';
import { useEffect, useRef, useState } from 'react';
import { type LoggerTextKey, loggerDictionaries } from '../shared/constants/localizations/logger.ts';
import { loggerFailureKind } from '../shared/failure.ts';
import type { LoggerConfig } from '../shared/index.ts';
import { LoggerConfigSchema, type LoggerPathPreview, type LoggerSettingsRemote, type LoggerSettingsSnapshot } from '../shared/remote.ts';

function notify(severity: NotificationInput['severity'], message: LoggerTextKey): void {
    const title = severity === 'success' ? 'successTitle' : severity === 'warning' ? 'warningTitle' : 'errorTitle';
    publishNotification({
        source: 'Logger',
        severity,
        title: locale => loggerDictionaries[locale][title],
        message: locale => loggerDictionaries[locale][message]
    });
}

function failureText(error: Error | undefined, fallback: LoggerTextKey): LoggerTextKey {
    const kind = loggerFailureKind(error);
    console.error(`dsh-logger: client request failed (${kind})`);
    if (kind === 'conflict') return 'errorConflict';
    if (kind === 'invalid') return 'errorInvalid';
    if (kind === 'unavailable') return 'errorUnavailable';
    return fallback;
}

export function useLoggerManagement(remote: LoggerSettingsRemote) {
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
    const sectionRef = useRef<HTMLElement>(null);
    const restoreFocus = useRef(false);
    useEffect(() => {
        if (busy || status === 'loading' || !restoreFocus.current) return;
        restoreFocus.current = false;
        // После блокировки или замены формы фокус может остаться на body. Не перехватываем его у другого элемента.
        const section = sectionRef.current;
        if (section && document.activeElement === document.body) {
            (section.querySelector<HTMLButtonElement>('footer button') ?? section.querySelector('button'))?.focus();
        }
    }, [busy, status]);
    const reload = (): void => {
        if (saving.current || status === 'loading') return;
        restoreFocus.current = true;
        previewSequence.current += 1;
        setPreview(undefined);
        setPreviewStatus('idle');
        setStatus('loading');
        setReloadVersion(value => value + 1);
    };
    const updateConfig = (value: LoggerConfig): void => {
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
                notify('error', failureText(error instanceof Error ? error : undefined, 'errorRead'));
                setStatus('error');
            });
        return () => {
            active = false;
        };
    }, [remote, reloadVersion]);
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
            console.error(`dsh-logger: path preview failed (${loggerFailureKind(error instanceof Error ? error : undefined)})`);
            setPreviewStatus('error');
        }
    };
    const save = async (next: LoggerConfig): Promise<void> => {
        if (!snapshot || saving.current || status === 'loading') return;
        const pathChanged = next.path !== snapshot.config.path;
        if (pathChanged && (previewStatus !== 'ready' || previewDraft !== (next.path ?? '') || !preview)) return;
        saving.current = true;
        restoreFocus.current = true;
        setBusy(true);
        try {
            const value = await remote.save({
                config: LoggerConfigSchema.parse(next),
                expectedConfig: snapshot.config,
                confirmPathChange: pathChanged,
                ...(pathChanged && preview ? { cleanupPaths: preview.deleted } : {})
            });
            if (mounted.current) {
                setSnapshot(value);
                setConfig(value.config);
                setStatus('saved');
            }
            // Результат записи, особенно предупреждение об очистке, нужен и после ухода со страницы.
            if (value.cleanupWarning) notify('warning', 'cleanupFailed');
            else notify('success', 'saved');
        } catch (error) {
            const failure = error instanceof Error ? error : undefined;
            if (mounted.current && pathChanged && loggerFailureKind(failure) === 'invalid') {
                console.error('dsh-logger: path rejected during save');
                setPreviewStatus('error');
                return;
            }
            notify('error', failureText(failure, 'errorSave'));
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
        previewPath
    };
}
