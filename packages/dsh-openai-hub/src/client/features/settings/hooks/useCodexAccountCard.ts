import { useState } from 'react';
import { duplicateModelIds } from '../../../../shared/accounts.ts';
import type { OpenAICodexText } from '../../../../shared/constants/localizations/OpenAICodexLocalization.ts';
import type { AccountSnapshot, ModelChoice, OpenAICodexSnapshot, ResetRequest } from '../../../../shared/remote.ts';
import { type OpenAICodexController, useCodexState } from '../openAICodexRuntime.ts';
import { useAccountIdentity } from './useAccountIdentity.ts';
import { useCodexAccountPolling } from './useCodexAccountPolling.ts';

const RESET_PREFIX = '@kalex/dsh-openai-hub.pending-reset';
const resetCreditKey = (label: string) => `${RESET_PREFIX}-credit:${label}`;
const resetRequestKey = (label: string) => `${RESET_PREFIX}-request:${label}`;
function readPendingReset(accountLabel: string): ResetRequest | undefined {
    try {
        const creditId = window.sessionStorage.getItem(resetCreditKey(accountLabel));
        const idempotencyKey = window.sessionStorage.getItem(resetRequestKey(accountLabel));
        if (
            !creditId ||
            !idempotencyKey ||
            !/^[A-Za-z0-9_-]{1,200}$/.test(creditId) ||
            !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(idempotencyKey)
        )
            return undefined;
        return { accountLabel, creditId, idempotencyKey, confirmed: true };
    } catch {
        return undefined;
    }
}
function savePendingReset(request: ResetRequest): void {
    try {
        window.sessionStorage.setItem(resetCreditKey(request.accountLabel), request.creditId);
        window.sessionStorage.setItem(resetRequestKey(request.accountLabel), request.idempotencyKey);
    } catch {
        /* Storage may be unavailable. */
    }
}
function clearPendingReset(accountLabel: string): void {
    try {
        window.sessionStorage.removeItem(resetCreditKey(accountLabel));
        window.sessionStorage.removeItem(resetRequestKey(accountLabel));
    } catch {
        /* Storage may be unavailable. */
    }
}
function clearPendingResetForLastAccount(): void {
    try {
        for (let index = window.sessionStorage.length - 1; index >= 0; index -= 1) {
            const key = window.sessionStorage.key(index);
            if (key?.startsWith(RESET_PREFIX)) window.sessionStorage.removeItem(key);
        }
    } catch {
        /* Storage may be unavailable. */
    }
}
export interface UseCodexAccountCardResult {
    readonly labelId: string;
    readonly modelModalOpen: boolean;
    readonly deleteModalOpen: boolean;
    readonly renameOpen: boolean;
    readonly identity: ReturnType<typeof useAccountIdentity>;
    readonly draft: readonly ModelChoice[];
    readonly duplicateIds: ReadonlySet<string>;
    readonly canSaveModels: boolean;
    readonly error: string;
    readonly busy: boolean;
    readonly resetCard: string;
    readonly pendingReset: ResetRequest | undefined;
    readonly resetResult: string;
    openRename(): void;
    cancelRename(): void;
    closeModels(): void;
    readonly lastEnabledId: string | undefined;
    setDeleteModalOpen(value: boolean): void;
    setResetCard(value: string): void;
    updateModel(index: number, patch: Partial<ModelChoice>): void;
    moveModel(fromIndex: number, toIndex: number): void;
    saveRename(): Promise<void>;
    setAutoRefresh(value: boolean): void;
    run(action: () => Promise<OpenAICodexSnapshot>): Promise<boolean>;
    openModels(): void;
    saveModels(): Promise<void>;
    confirmReset(): Promise<void>;
    deleteAccount(): Promise<void>;
    refreshCatalog(): Promise<boolean>;
    refreshUsage(): Promise<boolean>;
}
export function useCodexAccountCard(
    account: AccountSnapshot,
    controller: OpenAICodexController,
    text: (key: OpenAICodexText) => string,
    onRenamed: (previousLabel: string, newLabel: string) => void
): UseCodexAccountCardResult {
    const { snapshot } = useCodexState(controller);
    const identity = useAccountIdentity(snapshot?.accounts ?? [], account);
    const [modelModalOpen, setModelModalOpen] = useState(false),
        [deleteModalOpen, setDeleteModalOpen] = useState(false);
    const [renameOpen, setRenameOpen] = useState(false);
    const [draft, setDraft] = useState<ModelChoice[]>(account.models.map(model => ({ ...model })));
    const [error, setError] = useState<OpenAICodexText>(),
        [busy, setBusy] = useState(false),
        [resetCard, setResetCard] = useState('');
    const [pendingReset, setPendingReset] = useState<ResetRequest | undefined>(() => readPendingReset(account.accountLabel));
    useCodexAccountPolling(account, controller);
    const run = async (action: () => Promise<OpenAICodexSnapshot>, showError = true): Promise<boolean> => {
        setBusy(true);
        setError(undefined);
        try {
            await action();
            return true;
        } catch {
            if (showError) setError('actionFailed');
            return false;
        } finally {
            setBusy(false);
        }
    };
    const openRename = () => {
        identity.reset();
        setError(undefined);
        setRenameOpen(true);
    };
    const cancelRename = () => {
        if (busy) return;
        setError(undefined);
        setRenameOpen(false);
    };
    const saveRename = async () => {
        if (busy || identity.invalid) return;
        const { label, displayName } = identity;
        await run(() =>
            controller.updateAccount(
                account.accountLabel,
                label,
                account.autoRefreshLimits,
                result => {
                    if (result.accountErrors) return identity.reject(result.accountErrors);
                    if (!result.accounts.some(candidate => candidate.accountLabel === label)) return;
                    if (label !== account.accountLabel) {
                        // Переносим повтор сброса и выбор записи до монтирования карточки с новой меткой.
                        clearPendingReset(label);
                        if (pendingReset) savePendingReset({ ...pendingReset, accountLabel: label });
                        clearPendingReset(account.accountLabel);
                        onRenamed(account.accountLabel, label);
                    }
                    setRenameOpen(false);
                },
                displayName
            )
        );
    };
    const setAutoRefresh = (value: boolean) => {
        void run(() => controller.updateAccount(account.accountLabel, account.accountLabel, value));
    };
    const refreshCatalog = () => run(() => controller.refreshCatalog(account.accountLabel, 'manual'), false);
    const refreshUsage = () => run(() => controller.refreshUsage(account.accountLabel));
    const [rejectedIds, setRejectedIds] = useState<readonly string[]>([]);
    const duplicateIds = duplicateModelIds(draft);
    for (const id of rejectedIds) duplicateIds.add(id);
    const enabled = draft.filter(model => model.enabled);
    const canSaveModels = !busy && !duplicateIds.size && enabled.length > 0;
    const openModels = () => {
        setError(undefined);
        setRejectedIds([]);
        setDraft(account.models.map(model => ({ ...model })));
        setModelModalOpen(true);
    };
    const updateModel = (index: number, patch: Partial<ModelChoice>) => {
        const model = draft[index];
        if (patch.name !== undefined && model && rejectedIds.includes(model.id)) setRejectedIds([]);
        setDraft(rows => rows.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row)));
    };
    const moveModel = (fromIndex: number, toIndex: number) =>
        setDraft(rows => {
            if (busy || fromIndex < 0 || fromIndex >= rows.length || toIndex < 0 || toIndex >= rows.length || fromIndex === toIndex)
                return rows;
            const next = [...rows];
            const [model] = next.splice(fromIndex, 1);
            if (!model) return rows;
            next.splice(toIndex, 0, model);
            return next;
        });
    const saveModels = async () => {
        if (!canSaveModels) return;
        await run(async () => {
            const result = await controller.saveModels(account.accountLabel, draft);
            if (result.duplicateModelIds?.length) setRejectedIds(result.duplicateModelIds);
            else setModelModalOpen(false);
            return result;
        });
    };
    const confirmReset = async () => {
        if (!resetCard || (pendingReset && pendingReset.creditId !== resetCard)) return;
        const request: ResetRequest = pendingReset ?? {
            accountLabel: account.accountLabel,
            creditId: resetCard,
            idempotencyKey: crypto.randomUUID(),
            confirmed: true
        };
        savePendingReset(request);
        setPendingReset(request);
        setBusy(true);
        setError(undefined);
        try {
            const resultSnapshot = await controller.consumeReset(request);
            const result = resultSnapshot.accounts.find(candidate => candidate.accountLabel === account.accountLabel)?.resetResult;
            if (result && result !== 'unknown' && result !== 'pending' && result !== 'account_changed') {
                clearPendingReset(account.accountLabel);
                setPendingReset(undefined);
            }
            setResetCard('');
        } catch {
            setError('resetError');
        } finally {
            setBusy(false);
        }
    };
    const deleteAccount = async () => {
        if (!(await run(() => controller.deleteAccount(account.accountLabel)))) return;
        clearPendingReset(account.accountLabel);
        if ((controller.getSnapshot().snapshot?.accounts.length ?? 0) === 0) clearPendingResetForLastAccount();
        setDeleteModalOpen(false);
    };
    const resetResult = (() => {
        switch (account.resetResult) {
            case 'reset':
                return text('resetSuccess');
            case 'already_redeemed':
                return text('resetAlreadyUsed');
            case 'no_credit':
                return text('resetNoCredit');
            case 'nothing_to_reset':
                return text('resetNothing');
            case 'unknown':
            case 'pending':
                return text('resetPending');
            case 'account_changed':
                return text('resetAccountChanged');
            case 'unavailable':
                return text('resetUnavailable');
            default:
                return '';
        }
    })();
    return {
        labelId: identity.labelId,
        modelModalOpen,
        deleteModalOpen,
        renameOpen,
        identity,
        draft,
        duplicateIds,
        canSaveModels,
        error: error ? text(error) : '',
        busy,
        resetCard,
        pendingReset,
        resetResult,
        openRename,
        cancelRename,
        closeModels() {
            if (busy) return;
            setError(undefined);
            setModelModalOpen(false);
        },
        lastEnabledId: enabled.length === 1 ? enabled[0]?.id : undefined,
        setDeleteModalOpen,
        setResetCard,
        updateModel,
        moveModel,
        saveRename,
        setAutoRefresh,
        run,
        openModels,
        saveModels,
        confirmReset,
        deleteAccount,
        refreshCatalog,
        refreshUsage
    };
}
