import { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_GLOBAL_SETTINGS } from '../../../../shared/constants/constants.ts';
import type { GlobalSettings, ProjectSettings, RouterPostBody, RouterStateResponse } from '../../../../shared/models/RouterModels.ts';
import { reportProjectFailure } from '../../../app/routerLogger.ts';
import { onGlobalSettingsSaved } from '../../global-settings/globalSettingsApi.ts';
import { applyProjectEdits, type ProjectEdits, projectEdits } from '../services/projectSettings.ts';
import { checkedRouterState, routerApi } from '../services/routerApi.ts';
import { type RouterPoller, startRouterPolling } from '../services/routerPolling.ts';

export function useRouterData(sessionId: string) {
    const [panel, setPanel] = useState<{ data: RouterStateResponse; settings: ProjectSettings; unconfirmed?: ProjectEdits }>();
    const [readFailure, setReadFailure] = useState<{ message: string; pending: boolean }>();
    const [actionError, setActionError] = useState('');
    const [busy, setBusy] = useState(false);
    const [points, setPoints] = useState<Array<{ timestamp: number; tokens: number }>>([]);
    const loadRequestRef = useRef<AbortController | undefined>(undefined);
    const poller = useRef<RouterPoller | undefined>(undefined);
    const savingProject = useRef<'normal' | 'backoff' | undefined>(undefined);
    const postRequestsRef = useRef(new Set<AbortController>());
    const activeRef = useRef(true);
    const lastSaved = useRef<GlobalSettings | undefined>(undefined);
    const interval = useRef<number | undefined>(undefined);

    const reload = useCallback(
        async (signal?: AbortSignal): Promise<boolean> => {
            // Пропущенный из-за записи такт не меняет интервал предыдущего чтения.
            if (savingProject.current) return savingProject.current === 'normal';
            const activeRequest = loadRequestRef.current;
            // Опрос не прерывает ручное чтение. После действия прежний снимок уже не актуален.
            if (activeRequest && !activeRequest.signal.aborted) {
                if (signal) return false;
                activeRequest.abort();
            }
            const controller = new AbortController();
            const abortLoad = (): void => controller.abort();
            if (signal?.aborted) controller.abort();
            else signal?.addEventListener('abort', abortLoad, { once: true });
            loadRequestRef.current = controller;
            // И ручной повтор, и опрос могут первыми начать повторную загрузку.
            setReadFailure(current => current && { ...current, pending: true });
            try {
                const before = lastSaved.current;
                const response = await routerApi.loadState(sessionId, controller.signal);
                if (controller.signal.aborted) return false;
                const body = checkedRouterState(response, sessionId);
                setReadFailure(undefined);
                // Запоздалый ответ опроса не должен откатывать подтверждённую запись.
                const saved = lastSaved.current;
                const data = saved && saved !== before ? { ...body, globalSettings: saved } : body;
                // Интервал из снимка применяется к следующему такту, не вызывая повторного чтения.
                interval.current = data.globalSettings.pollingIntervalMs;
                if (!signal) poller.current?.schedule(true);
                setPanel(current => ({
                    data,
                    settings: current
                        ? applyProjectEdits(current.data.settings, current.settings, body.settings, current.unconfirmed)
                        : body.settings
                }));
                setPoints(current => [...current, { timestamp: Date.now(), tokens: body.metrics.estimatedTokens }].slice(-30));
                return true;
            } catch (cause) {
                if (!controller.signal.aborted) {
                    const message = reportProjectFailure('load_state', cause instanceof Error ? cause : undefined);
                    setReadFailure({ message, pending: false });
                    if (!signal) poller.current?.schedule(false);
                }
                return false;
            } finally {
                signal?.removeEventListener('abort', abortLoad);
                if (loadRequestRef.current === controller) {
                    loadRequestRef.current = undefined;
                    if (controller.signal.aborted) setReadFailure(current => current && { ...current, pending: false });
                }
            }
        },
        [sessionId]
    );

    const startPolling = useCallback(() => {
        poller.current?.stop();
        poller.current = startRouterPolling(reload, () => interval.current ?? DEFAULT_GLOBAL_SETTINGS.pollingIntervalMs);
        return () => {
            poller.current?.stop();
            poller.current = undefined;
        };
    }, [reload]);

    useEffect(
        () =>
            onGlobalSettingsSaved(globalSettings => {
                lastSaved.current = globalSettings;
                setPanel(current => current && { ...current, data: { ...current.data, globalSettings } });
                // Явная смена интервала перезапускает только уже загруженную и видимую панель.
                if (interval.current === undefined || interval.current === globalSettings.pollingIntervalMs) return;
                interval.current = globalSettings.pollingIntervalMs;
                if (poller.current) startPolling();
            }),
        [startPolling]
    );

    useEffect(() => {
        const postRequests = postRequestsRef.current;
        activeRef.current = true;
        return () => {
            activeRef.current = false;
            loadRequestRef.current?.abort();
            loadRequestRef.current = undefined;
            for (const controller of postRequests) controller.abort();
        };
    }, []);

    const post = useCallback(
        async <T = void>(route: string, body: RouterPostBody = {}): Promise<T> => {
            const controller = new AbortController();
            if (route === 'settings') {
                // Опрос может увидеть уже записанные данные раньше ответа и затереть ввод после отправки.
                savingProject.current = readFailure ? 'backoff' : 'normal';
                loadRequestRef.current?.abort();
                // Даже при потере ответа сервер мог применить запись. До подтверждения или первого
                // чтения защищаем и возврат этих полей к исходным значениям, но не чужие правки.
                setPanel(
                    current =>
                        current && {
                            ...current,
                            unconfirmed: projectEdits(current.data.settings, current.settings, current.unconfirmed)
                        }
                );
            }
            postRequestsRef.current.add(controller);
            try {
                return await routerApi.post<T>(sessionId, route, body, controller.signal);
            } finally {
                if (route === 'settings') savingProject.current = undefined;
                postRequestsRef.current.delete(controller);
            }
        },
        [sessionId, readFailure]
    );

    // Открытие не меняет проект и не требует повторного чтения состояния.
    async function openFile(path: string): Promise<void> {
        setActionError('');
        try {
            await post('open-file', { path });
        } catch (cause) {
            if (activeRef.current) setActionError(reportProjectFailure('open_file', cause instanceof Error ? cause : undefined));
        }
    }

    const run = useCallback(
        async (action: () => Promise<void>, onFailure?: (error?: Error) => void): Promise<void> => {
            setBusy(true);
            setActionError('');
            try {
                await action();
                if (activeRef.current) await reload();
            } catch (cause) {
                if (!activeRef.current) return;
                const failure = cause instanceof Error ? cause : undefined;
                if (onFailure) onFailure(failure);
                else setActionError(reportProjectFailure('project_action', failure));
            } finally {
                if (activeRef.current) setBusy(false);
            }
        },
        [reload]
    );

    const data = panel?.data;
    const settings = panel?.settings;
    function setDraft(update: (draft: ProjectSettings) => ProjectSettings) {
        setPanel(current => current && { ...current, settings: update(current.settings) });
    }
    function confirmProject(saved: ProjectSettings) {
        if (!settings) return;
        setPanel(
            current =>
                current && {
                    data: { ...current.data, settings: saved },
                    settings: applyProjectEdits(settings, current.settings, saved)
                }
        );
    }
    function retry() {
        if (readFailure?.message === 'inactiveSession') {
            void run(
                () => post('reinitialize'),
                cause => {
                    reportProjectFailure('project_action', cause);
                    setActionError('reinitializeUnconfirmed');
                }
            );
        } else void reload();
    }
    const retrying = !panel && (busy || readFailure?.pending === true);
    return {
        data,
        settings,
        setDraft,
        confirmProject,
        readError: readFailure?.message,
        actionError,
        openFile,
        busy,
        slowPoll: Boolean(readFailure),
        points,
        startPolling,
        reload,
        post,
        run,
        retry,
        retrying
    };
}
