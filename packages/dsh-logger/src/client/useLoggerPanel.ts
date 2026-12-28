import type { FieldValidator } from '@kalex/dsh-core';
import { useEffect, useId, useRef, useState } from 'react';
import { type LoggerText, loggerDictionaries } from '../shared/constants/localizations/logger.ts';
import { DEFAULT_LEVEL, DEFAULT_MAX_FILE_BYTES, type LoggerConfig, type LoggerPolicy } from '../shared/index.ts';
import type { LoggerManagementPanelProps } from './LoggerManagementPanel.tsx';
import { invalidRuleId } from './ruleFields.ts';

const validateLimit: FieldValidator<number | undefined> = value =>
    value !== undefined && (!Number.isSafeInteger(value) || value < 1024) ? 'limitError' : undefined;
const MIB = 1048576;

function sameRules(left: readonly string[] = [], right: readonly string[] = []): boolean {
    return left === right || (left.length === right.length && left.every((value, index) => value === right[index]));
}

function samePolicy(left: LoggerPolicy, right: LoggerPolicy): boolean {
    return (
        left === right ||
        (left.enabled === right.enabled &&
            left.level === right.level &&
            left.maxFileBytes === right.maxFileBytes &&
            sameRules(left.sanitizer?.keys, right.sanitizer?.keys) &&
            sameRules(left.sanitizer?.paths, right.sanitizer?.paths))
    );
}

function sameSettings(left: LoggerConfig, right: LoggerConfig): boolean {
    if (!samePolicy(left, right)) return false;
    if (left.plugins === right.plugins) return true;
    const names = Object.keys(left.plugins ?? {});
    return (
        names.length === Object.keys(right.plugins ?? {}).length &&
        names.every(name => {
            const current = left.plugins?.[name];
            const saved = right.plugins?.[name];
            return current && saved && samePolicy(current, saved);
        })
    );
}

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
    const settingsChanged = !sameSettings(props.config, baseline);
    const dirty = pathChanged || settingsChanged;
    const pathId = useId();
    const previewMatches = props.previewDraft === pathDraft;
    const previewReady = props.pathPreviewStatus === 'ready' && previewMatches && props.pathPreview !== undefined;
    const checkingPath = confirming && previewMatches && props.pathPreviewStatus === 'loading';
    const pathDialogOpen = confirming && previewReady;
    const rejectedPath = !props.busy && pathChanged && previewMatches && props.pathPreviewStatus === 'error';
    const pathError = rejectedPath ? props.pathError : undefined;
    useEffect(() => {
        if (rejectedPath || checkingPath) document.getElementById(pathId)?.focus();
    }, [rejectedPath, checkingPath, pathId]);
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
    const pendingFocus = useRef<string | HTMLElement | undefined>(undefined);
    const previewOpener = useRef<HTMLElement | undefined>(undefined);
    useEffect(() => {
        if (!pendingFocus.current) return;
        if (typeof pendingFocus.current === 'string') focusField(pendingFocus.current);
        else pendingFocus.current.focus();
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
            const active = footerRef.current?.ownerDocument.activeElement;
            previewOpener.current = active instanceof HTMLElement && active.closest('form') ? active : undefined;
            setPreviewConfig(props.config);
            props.onPreviewPath?.(path);
        } else props.onSave?.(next);
    };
    const cancelPath = (): void => {
        props.onInvalidatePreview?.();
        setPreviewConfig(undefined);
        // Проверка временно блокирует инициатора. После отмены он доступен только при других правках.
        pendingFocus.current = settingsChanged && previewOpener.current?.isConnected ? previewOpener.current : pathId;
        setPathDraft(baseline.path ?? '');
    };
    const confirmPath = (): void => {
        if (!confirming || !previewReady || props.busy || props.loading) return;
        props.onSave?.(next);
        setPreviewConfig(undefined);
    };
    const text: LoggerText = props.text ?? (key => loggerDictionaries.en[key]);
    const level = props.config.level ?? DEFAULT_LEVEL;
    const levelOptions = (['debug', 'info', 'warn', 'error'] as const).map(value => ({
        value,
        label: text(value === 'error' ? 'levelError' : value)
    }));
    const setPlugin = (name: string, policy: LoggerPolicy): void => {
        const plugins = { ...props.config.plugins };
        // Возврат к наследованию не создаёт запись для пакета без сохранённых настроек.
        if (!baseline.plugins?.[name] && samePolicy(policy, { enabled: true })) delete plugins[name];
        else plugins[name] = policy;
        props.onChange({ ...props.config, plugins });
    };
    const names = props.packageNames ?? Object.keys(props.config.plugins ?? {});
    const query = search.trim().toLowerCase();
    const visible = names
        .filter(name => name.toLowerCase().includes(query))
        .map(name => {
            const policy = props.config.plugins?.[name] ?? { enabled: true };
            const id = pluginLimitId(name);
            const pluginLimit = limitText(id, policy.maxFileBytes);
            const overrides: string[] = [];
            if (policy.level !== undefined)
                overrides.push(levelOptions.find(option => option.value === policy.level)?.label ?? policy.level);
            if (policy.maxFileBytes !== undefined) overrides.push(`${pluginLimit} ${text('mib')}`);
            if (policy.sanitizer?.keys?.some(key => key.trim()) || policy.sanitizer?.paths?.some(entry => entry.trim()))
                overrides.push(text('sanitizer'));
            return { name, policy, expanded: expanded.includes(name), limitId: id, switchId: `enabled-${id}`, pluginLimit, overrides };
        });
    return {
        text,
        level,
        levelOptions,
        limit: limitText(limitId, props.config.maxFileBytes ?? DEFAULT_MAX_FILE_BYTES),
        setPlugin,
        visible,
        connectedCount: names.length,
        enabledCount: names.filter(name => props.config.plugins?.[name]?.enabled !== false).length,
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
            if (dirty && !rejectedPath) props.onInvalidatePreview?.();
            setPreviewConfig(undefined);
            if (dirty) setReloadConfirming(true);
            else props.onReload?.();
        },
        search,
        setSearch,
        toggle: (name: string) =>
            setExpanded(values => (values.includes(name) ? values.filter(value => value !== name) : [...values, name])),
        pathId,
        limitId,
        editLimit,
        invalidLimit: validateLimit,
        pathError,
        pathDraft,
        normalizePath: () => setPathDraft(path),
        setPathDraft: (value: string) => {
            props.onInvalidatePreview?.();
            setPreviewConfig(undefined);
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
            if (rejectedPath) props.onInvalidatePreview?.();
            setValidateRules(false);
            setLimitDrafts({});
            props.onChange(baseline);
            setPathDraft(baseline.path ?? '');
            setPreviewConfig(undefined);
        }
    };
}
