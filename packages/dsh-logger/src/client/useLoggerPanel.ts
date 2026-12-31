import type { FieldValidator } from '@kalex/dsh-core';
import { useEffect, useId, useRef, useState } from 'react';
import { type LoggerText, type LoggerTextKey, loggerDictionaries } from '../shared/constants/localizations/logger.ts';
import { DEFAULT_LEVEL, DEFAULT_MAX_FILE_BYTES, type LoggerConfig, type LoggerPolicy } from '../shared/index.ts';
import type { LoggerManagementPanelProps } from './LoggerManagementPanel.tsx';
import { invalidRuleId } from './ruleFields.ts';
import { samePolicy, sameSettings } from './settingsComparison.ts';

const validateLimit: FieldValidator<number | undefined> = value =>
    value !== undefined && (!Number.isSafeInteger(value) || value < 1024) ? 'limitError' : undefined;
const MIB = 1048576;

function formatLimit(bytes: number): string {
    const value = bytes / MIB;
    if (Number.isInteger(value)) return String(value);
    // Миллионная доля МиБ чуть больше байта. Сокращаем запись только при точном обратном пересчёте.
    for (const digits of [6, 7]) {
        const compact = Number(value.toFixed(digits));
        if (Math.round(compact * MIB) === bytes) return String(compact);
    }
    return String(value);
}

function focusField(id: string): boolean {
    const field = document.getElementById(id);
    if (!field) return false;
    const details = field.closest('details');
    if (details) details.open = true;
    field.focus();
    return true;
}

function feedback(props: LoggerManagementPanelProps, checkingPath: boolean, dirty: boolean): LoggerTextKey | undefined {
    if (props.busy) return 'saving';
    if (props.loading) return 'loading';
    if (checkingPath) return 'previewLoading';
    return dirty ? 'dirty' : props.result;
}

export function useLoggerPanel(props: LoggerManagementPanelProps) {
    const [reloadConfirming, setReloadConfirming] = useState(false);
    const [original] = useState(props.config);
    const baseline = props.savedConfig ?? original;
    const pathDraft = props.config.path ?? '';
    const [previewConfig, setPreviewConfig] = useState<LoggerConfig>();
    const confirming = previewConfig === props.config;
    const [search, setSearch] = useState('');
    const [expanded, setExpanded] = useState<readonly string[]>([]);
    const path = pathDraft.trim();
    const pathChanged = path !== (baseline.path ?? '');
    const withPath = (value: string): LoggerConfig => {
        if (value === pathDraft) return props.config;
        const { path: _previous, ...rest } = props.config;
        return value || baseline.path ? { ...rest, path: value } : rest;
    };
    const next = withPath(path);
    const settingsChanged = !sameSettings(props.config, baseline);
    const dirty = pathChanged || settingsChanged;
    const pathId = useId();
    const previewMatches = props.previewDraft === pathDraft;
    const previewReady = props.pathPreviewStatus === 'ready' && previewMatches && props.pathPreview !== undefined;
    const checkingPath = confirming && previewMatches && props.pathPreviewStatus === 'loading';
    const pathDialogOpen = confirming && previewReady;
    const rejectedPath = !props.busy && previewMatches && props.pathPreviewStatus === 'error';
    const pathError = rejectedPath ? props.pathError : undefined;
    useEffect(() => {
        if (rejectedPath || checkingPath) document.getElementById(pathId)?.focus();
    }, [rejectedPath, checkingPath, pathId]);
    const [localLimits, setLocalLimits] = useState<Readonly<Record<string, string>>>({});
    const limitDrafts = props.limits ?? localLimits;
    const [validateRules, setValidateRules] = useState(false);
    const footerRef = useRef<HTMLElement>(null);
    const limitId = `${pathId}-limit`;
    const pluginLimitId = (name: string): string => `${limitId}-${encodeURIComponent(name)}`;
    // При наборе дробного числа не подменяем МиБ результатом округления до байтов.
    const limitText = (id: string, bytes: number | undefined): string => {
        if (bytes === undefined) return '';
        const draft = limitDrafts[id];
        return draft !== undefined && Math.round(Number(draft) * MIB) === bytes ? draft : formatLimit(bytes);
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
        if (pathDraft !== path) props.onChange(next);
        if (pathChanged) {
            const active = footerRef.current?.ownerDocument.activeElement;
            previewOpener.current = active instanceof HTMLElement && active.closest('form') ? active : undefined;
            setPreviewConfig(next);
            props.onPreviewPath?.(path);
        } else props.onSave?.(next);
    };
    const cancelPath = (): void => {
        props.onInvalidatePreview?.();
        setPreviewConfig(undefined);
        // Проверка временно блокирует инициатора. После отмены он доступен только при других правках.
        pendingFocus.current = settingsChanged && previewOpener.current?.isConnected ? previewOpener.current : pathId;
        props.onChange(withPath(baseline.path ?? ''));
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
    const withPlugin = (name: string, policy: LoggerPolicy): LoggerConfig => {
        const plugins = { ...props.config.plugins };
        // Возврат к наследованию не создаёт запись для пакета без сохранённых настроек.
        if (!baseline.plugins?.[name] && samePolicy(policy, { enabled: true })) delete plugins[name];
        else plugins[name] = policy;
        return { ...props.config, plugins };
    };
    const changeLimits = (config: LoggerConfig, limits: Readonly<Record<string, string>>) => {
        if (props.limits) props.onChange(config, limits);
        else {
            setLocalLimits(limits);
            props.onChange(config);
        }
    };
    // Идентификаторы полей меняются при возврате. Для общего лимита используем пустой ключ, для остальных имя пакета.
    const editLimit = (value: string, name = '') => {
        const limits = { ...limitDrafts, [name]: value };
        const maxFileBytes = Math.round(Number(value) * MIB);
        if (!name) return changeLimits({ ...props.config, maxFileBytes }, limits);
        const { maxFileBytes: _removed, ...rest } = props.config.plugins?.[name] ?? { enabled: true };
        changeLimits(withPlugin(name, value === '' ? rest : { ...rest, maxFileBytes }), limits);
    };
    const names = props.packageNames ?? Object.keys(props.config.plugins ?? {});
    const query = search.trim().toLowerCase();
    const visible = names
        .filter(name => name.toLowerCase().includes(query))
        .map(name => {
            const policy = props.config.plugins?.[name] ?? { enabled: true };
            const id = pluginLimitId(name);
            const pluginLimit = limitText(name, policy.maxFileBytes);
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
        limit: limitText('', props.config.maxFileBytes ?? DEFAULT_MAX_FILE_BYTES),
        setPlugin: (name: string, policy: LoggerPolicy) => props.onChange(withPlugin(name, policy)),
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
        normalizePath: () => {
            if (pathDraft !== path) props.onChange(next);
        },
        setPathDraft: (value: string) => {
            setPreviewConfig(undefined);
            props.onChange(withPath(value));
        },
        checkingPath,
        confirming: pathDialogOpen,
        previewReady,
        dirty,
        feedback: feedback(props, checkingPath, dirty),
        submit,
        cancelPath,
        confirmPath,
        cancel: () => {
            if (props.onReload) footerRef.current?.querySelector('button')?.focus();
            if (rejectedPath) props.onInvalidatePreview?.();
            setValidateRules(false);
            changeLimits(baseline, {});
            setPreviewConfig(undefined);
        }
    };
}
