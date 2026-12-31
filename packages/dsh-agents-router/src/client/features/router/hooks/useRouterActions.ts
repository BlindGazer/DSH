import type React from 'react';
import { useState } from 'react';
import type { DiagnosisData, ProjectSettings, RouterPostBody } from '../../../../shared/models/RouterModels.ts';
import { InvalidRouterResponse, reportProjectFailure } from '../../../app/routerLogger.ts';
import { confirmedProjectSettings, type ProjectSettingsReply } from '../services/projectSettings.ts';

export type ProjectNotice = 'saved' | 'saveProjectFailed';
export type LogNotice = 'copied' | 'deleted' | 'copyLogFailed' | 'deleteLogFailed';

interface RouterActionOptions {
    settings: ProjectSettings | undefined;
    setDraft(update: (draft: ProjectSettings) => ProjectSettings): void;
    confirmProject(saved: ProjectSettings): void;
    post<T = void>(route: string, body?: RouterPostBody): Promise<T>;
    run(action: () => Promise<void>, onFailure?: (error?: Error) => void): Promise<void>;
    auditText: string;
    discardAudit(): void;
}

export function useRouterActions({ settings, setDraft, confirmProject, post, run, auditText, discardAudit }: RouterActionOptions) {
    const [path, setPath] = useState('');
    const [inspectPath, setInspectPath] = useState('');
    const [diagnosis, setDiagnosis] = useState<DiagnosisData>();
    const [projectNotice, setProjectNotice] = useState<ProjectNotice | 'saving'>();
    const [logNotice, setLogNotice] = useState<LogNotice | symbol>();

    function editProject(update: (draft: ProjectSettings) => ProjectSettings) {
        setProjectNotice(current => (current === 'saveProjectFailed' ? current : undefined));
        setDraft(update);
    }
    const updateProject = <K extends keyof ProjectSettings>(key: K, value: ProjectSettings[K]): void => {
        editProject(current => ({ ...current, [key]: value }));
    };
    const updateCategory = (category: keyof ProjectSettings['logCategories'], checked: boolean): void => {
        editProject(current => ({ ...current, logCategories: { ...current.logCategories, [category]: checked } }));
    };
    const saveProject = (input: ProjectSettings): Promise<void> => {
        if (!settings || projectNotice === 'saving') return Promise.resolve();
        setProjectNotice('saving');
        return run(
            async () => {
                const reply = await post<ProjectSettingsReply | null>('settings', { settings: input });
                confirmProject(confirmedProjectSettings(reply));
                // Новая правка отменяет только подтверждение успеха, но не сообщение об отказе.
                setProjectNotice(current => (current === 'saving' ? 'saved' : current));
            },
            cause => {
                reportProjectFailure('save_project', cause);
                setProjectNotice('saveProjectFailed');
            }
        );
    };
    const addPath = (event: React.FormEvent): void => {
        event.preventDefault();
        if (!path.trim()) return;
        const value = path.trim();
        void run(async () => {
            await post('workset', { action: 'add', path: value });
            setPath('');
        });
    };
    const inspect = (event: React.FormEvent): void => {
        event.preventDefault();
        if (!inspectPath.trim()) return;
        void run(async () => {
            const result = await post<DiagnosisData>('diagnose', { path: inspectPath.trim() });
            setDiagnosis(result);
        });
    };
    const clearLog = (): void => {
        setLogNotice(undefined);
        void run(
            async () => {
                const reply = await post<{ ok?: boolean } | null>('audit/delete');
                if (reply?.ok !== true) throw new InvalidRouterResponse('Invalid log deletion response');
                discardAudit();
                setLogNotice('deleted');
            },
            cause => {
                reportProjectFailure('delete_log', cause);
                setLogNotice('deleteLogFailed');
            }
        );
    };
    const copyLog = async (): Promise<void> => {
        const pending = Symbol('copy');
        setLogNotice(pending);
        const finish = (result: LogNotice) => setLogNotice(current => (current === pending ? result : current));
        try {
            await navigator.clipboard.writeText(auditText);
            finish('copied');
        } catch {
            reportProjectFailure('copy_log');
            finish('copyLogFailed');
        }
    };

    return {
        path,
        setPath,
        inspectPath,
        setInspectPath,
        diagnosis,
        projectNotice: projectNotice === 'saving' ? undefined : projectNotice,
        logNotice: typeof logNotice === 'string' ? logNotice : undefined,
        updateProject,
        updateCategory,
        saveProject,
        addPath,
        inspect,
        clearLog,
        copyLog
    };
}
