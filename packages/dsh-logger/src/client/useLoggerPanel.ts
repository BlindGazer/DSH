import type { FieldValidator } from '@kalex/dsh-core';
import { useEffect, useId, useRef, useState } from 'react';
import type { LoggerConfig } from '../shared/index.ts';
import type { LoggerManagementPanelProps } from './LoggerManagementPanel.tsx';
import { invalidRuleId } from './ruleFields.ts';

const validateLimit: FieldValidator<number | undefined> = value =>
    value !== undefined && (!Number.isSafeInteger(value) || value < 1024) ? 'limitError' : undefined;
const MIB = 1048576;

function focusField(id: string): boolean {
    const field = document.getElementById(id);
    if (!field) return false;
    const details = field.closest('details');
    if (details) details.open = true;
    field.focus();
    return true;
}

export function useLoggerPanel(props: LoggerManagementPanelProps) {
    const [reloadConfirming, setReloadConfirming] = useState(false);
    const [original] = useState(props.config);
    const baseline = props.savedConfig ?? original;
    const [pathDraft, setPathDraft] = useState(props.config.path ?? '');
    const [previewConfig, setPreviewConfig] = useState<LoggerConfig>();
    const confirming = previewConfig === props.config;
    const [search, setSearch] = useState('');
    const [expanded, setExpanded] = useState<readonly string[]>([]);
    const path = pathDraft.trim();
    const pathChanged = path !== (baseline.path ?? '');
    const next: LoggerConfig = pathChanged ? { ...props.config, path } : props.config;
    const settingsChanged = JSON.stringify(props.config) !== JSON.stringify(baseline);
    const dirty = pathChanged || settingsChanged;
    const pathId = useId();
    const previewMatches = props.previewDraft === pathDraft;
    const previewReady = props.pathPreviewStatus === 'ready' && previewMatches && props.pathPreview !== undefined;
    const checkingPath = confirming && previewMatches && props.pathPreviewStatus === 'loading';
    const pathDialogOpen = confirming && previewReady;
    const [confirmedPath, setConfirmedPath] = useState<string>();
    const pathError =
        !props.busy && (confirming || confirmedPath === pathDraft) && previewMatches && props.pathPreviewStatus === 'error'
            ? props.pathError
            : undefined;
    useEffect(() => {
        if (pathError) document.getElementById(pathId)?.focus();
    }, [pathError, pathId]);
    const [limitDrafts, setLimitDrafts] = useState<Readonly<Record<string, string>>>({});
    const [validateRules, setValidateRules] = useState(false);
    const footerRef = useRef<HTMLElement>(null);
    const limitId = `${pathId}-limit`;
    const pluginLimitId = (name: string): string => `${limitId}-${encodeURIComponent(name)}`;
    // При наборе дробного числа не подменяем МиБ результатом округления до байтов.
    const limitText = (id: string, bytes: number | undefined): string => {
        if (bytes === undefined) return '';
        const draft = limitDrafts[id];
        return draft !== undefined && Math.round(Number(draft) * MIB) === bytes ? draft : String(bytes / MIB);
    };
    const editLimit = (id: string, value: string): number => {
        setLimitDrafts(current => ({ ...current, [id]: value }));
        return Math.round(Number(value) * MIB);
    };
    const pendingFocus = useRef<string | undefined>(undefined);
    useEffect(() => {
        if (!pendingFocus.current) return;
        focusField(pendingFocus.current);
        pendingFocus.current = undefined;
    });
    const submit = (): void => {
        if (!dirty || props.busy || props.loading || reloadConfirming || pathDialogOpen || checkingPath) return;
        setValidateRules(true);
        const invalidId = validateLimit(props.config.maxFileBytes) ? limitId : invalidRuleId(limitId, props.config.sanitizer);
        if (invalidId) {
            focusField(invalidId);
            return;
        }
        for (const [name, policy] of Object.entries(props.config.plugins ?? {})) {
            const scope = pluginLimitId(name);
            const id = validateLimit(policy.maxFileBytes) ? scope : invalidRuleId(scope, policy.sanitizer);
            if (!id) continue;
            if (focusField(id)) return;
            setSearch('');
            setExpanded(values => (values.includes(name) ? values : [...values, name]));
            pendingFocus.current = id;
            return;
        }
        setPathDraft(path);
        if (pathChanged) {
            setPreviewConfig(props.config);
            props.onPreviewPath?.(path);
        } else props.onSave?.(next);
    };
    const cancelPath = (): void => {
        setPreviewConfig(undefined);
        if (!settingsChanged) pendingFocus.current = pathId;
        setPathDraft(baseline.path ?? '');
    };
    const confirmPath = (): void => {
        if (!confirming || !previewReady || props.busy || props.loading) return;
        if (props.onPathChange && !props.onPathChange(pathDraft)) return;
        setConfirmedPath(pathDraft);
        props.onSave?.(next);
        setPreviewConfig(undefined);
    };
    return {
        footerRef,
        validateRules,
        reloadConfirming,
        cancelReload: () => setReloadConfirming(false),
        confirmReload: () => {
            setReloadConfirming(false);
            props.onReload?.();
        },
        reload: () => {
            if (props.busy || props.loading || reloadConfirming || pathDialogOpen) return;
            // Ответ на прежний запрос не должен открывать второе окно даже после отмены перезагрузки.
            setPreviewConfig(undefined);
            if (dirty) setReloadConfirming(true);
            else props.onReload?.();
        },
        search,
        setSearch,
        expanded,
        toggle: (name: string) =>
            setExpanded(values => (values.includes(name) ? values.filter(value => value !== name) : [...values, name])),
        pathId,
        limitId,
        pluginLimitId,
        limitText,
        editLimit,
        invalidLimit: validateLimit,
        pathError,
        pathDraft,
        normalizePath: () => setPathDraft(path),
        setPathDraft: (value: string) => {
            setPreviewConfig(undefined);
            setConfirmedPath(undefined);
            setPathDraft(value);
        },
        checkingPath,
        confirming: pathDialogOpen,
        previewReady,
        dirty,
        submit,
        cancelPath,
        confirmPath,
        cancel: () => {
            if (props.onReload) footerRef.current?.querySelector('button')?.focus();
            setConfirmedPath(undefined);
            setValidateRules(false);
            setLimitDrafts({});
            props.onChange(baseline);
            setPathDraft(baseline.path ?? '');
            setPreviewConfig(undefined);
        }
    };
}
