import { useLayoutEffect, useRef, useState } from 'react';
import { duplicateModelIds } from '../../../../shared/accounts.ts';
import type { OpenAICodexText } from '../../../../shared/constants/localizations/OpenAICodexLocalization.ts';
import type { AccountSnapshot, ModelChoice, OpenAICodexSnapshot, ResetRequest } from '../../../../shared/remote.ts';
import { notifyHub } from '../notifyHub.ts';
import type { OpenAICodexController } from '../openAICodexRuntime.ts';
import { useAccountIdentity } from './useAccountIdentity.ts';
import { useCodexAccountPolling } from './useCodexAccountPolling.ts';
import { useHubActionFocus } from './useHubActionFocus.ts';

const resetMessages = {
    reset: 'resetSuccess',
    already_redeemed: 'resetAlreadyUsed',
    no_credit: 'resetNoCredit',
    nothing_to_reset: 'resetNothing',
    unknown: 'resetPending',
    pending: 'resetPending',
    account_changed: 'resetAccountChanged',
    unavailable: 'resetUnavailable'
} as const;
export function useCodexAccountCard(
    account: AccountSnapshot,
    accounts: readonly AccountSnapshot[],
    controller: OpenAICodexController,
    text: (key: OpenAICodexText) => string,
    onRenamed: (previousLabel: string, newLabel: string) => void,
    onClose: () => void
) {
    const identity = useAccountIdentity(accounts, account);
    const [modelModalOpen, setModelModalOpen] = useState(false),
        [deleteModalOpen, setDeleteModalOpen] = useState(false);
    const [renameOpen, setRenameOpen] = useState(false);
    const [draft, setDraft] = useState<readonly ModelChoice[]>([]);
    const [usageFailed, setUsageFailed] = useState(false),
        [busy, setBusy] = useState(false),
        [resetCard, setResetCard] = useState('');
    const [pendingReset, setPendingReset] = useState(() => controller.pendingResets.get(account.accountLabel));
    const rememberAction = useHubActionFocus(busy);
    const settingsRef = useRef<HTMLElement>(null);
    const modelListRef = useRef<HTMLUListElement>(null);
    const movedModel = useRef<string>('');
    const opener = useRef('');
    // Вложенные действия заменяют содержимое окна, поэтому прежней кнопки уже нет в DOM.
    useLayoutEffect(() => {
        const action = renameOpen
            ? 'rename'
            : modelModalOpen
              ? 'models'
              : deleteModalOpen
                ? 'delete'
                : resetCard
                  ? `reset-${resetCard}`
                  : '';
        if (action) opener.current = action;
        else if (opener.current && !busy) {
            const target = [...(settingsRef.current?.querySelectorAll<HTMLElement>('[data-action]') ?? [])].find(
                item => item.dataset.action === opener.current
            );
            target?.querySelector('button')?.focus();
            opener.current = '';
        }
    }, [renameOpen, modelModalOpen, deleteModalOpen, resetCard, busy]);
    useLayoutEffect(() => {
        if (!movedModel.current) return;
        const index = draft.findIndex(model => model.id === movedModel.current);
        modelListRef.current?.children[index]?.querySelector<HTMLButtonElement>('button[data-model]')?.focus();
        movedModel.current = '';
    }, [draft]);
    useCodexAccountPolling(account, controller);
    const run = async (action: () => Promise<OpenAICodexSnapshot>): Promise<boolean> => {
        rememberAction();
        setBusy(true);
        setUsageFailed(false);
        try {
            await action();
            return true;
        } catch {
            return false;
        } finally {
            setBusy(false);
        }
    };
    const openRename = () => {
        identity.reset();
        setRenameOpen(true);
    };
    const cancelRename = () => {
        if (busy) return;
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
                        controller.pendingResets.clear(label);
                        if (pendingReset) controller.pendingResets.set({ ...pendingReset, accountLabel: label });
                        controller.pendingResets.clear(account.accountLabel);
                        onRenamed(account.accountLabel, label);
                    }
                    notifyHub('success', 'renameTitle', 'accountSaved');
                    setRenameOpen(false);
                },
                displayName
            )
        );
    };
    const refreshCatalog = () => run(() => controller.refreshCatalog(account.accountLabel, 'manual'));
    const refreshUsage = async () => {
        if (!(await run(() => controller.refreshUsage(account.accountLabel)))) setUsageFailed(true);
    };
    const [rejectedIds, setRejectedIds] = useState<readonly string[]>([]);
    const duplicateIds = duplicateModelIds(draft);
    for (const id of rejectedIds) duplicateIds.add(id);
    const enabled = draft.filter(model => model.enabled);
    const canSaveModels = !busy && !duplicateIds.size && enabled.length > 0;
    const openModels = () => {
        setRejectedIds([]);
        setDraft(account.models);
        setModelModalOpen(true);
    };
    const updateModel = (index: number, patch: Partial<ModelChoice>) => {
        const model = draft[index];
        if (patch.name !== undefined && model && rejectedIds.includes(model.id)) setRejectedIds([]);
        setDraft(rows => rows.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row)));
    };
    const moveModel = (fromIndex: number, toIndex: number) => {
        if (busy || !draft[fromIndex] || !draft[toIndex] || fromIndex === toIndex) return;
        movedModel.current = draft[fromIndex].id;
        setDraft(rows => {
            const next = [...rows];
            const [model] = next.splice(fromIndex, 1);
            if (!model) return rows;
            next.splice(toIndex, 0, model);
            return next;
        });
    };
    const saveModels = async () => {
        if (!canSaveModels) return;
        await run(async () => {
            const result = await controller.saveModels(account.accountLabel, draft);
            if (result.duplicateModelIds?.length) setRejectedIds(result.duplicateModelIds);
            else {
                setModelModalOpen(false);
                notifyHub('success', 'models', 'modelsSaved');
            }
            return result;
        });
    };
    const confirmReset = async () => {
        if (
            busy ||
            !resetCard ||
            (pendingReset ? pendingReset.creditId !== resetCard : !account.resetCards.some(card => card.id === resetCard))
        )
            return;
        const request: ResetRequest = pendingReset ?? {
            accountLabel: account.accountLabel,
            creditId: resetCard,
            idempotencyKey: crypto.randomUUID(),
            confirmed: true
        };
        controller.pendingResets.set(request);
        setPendingReset(request);
        await run(async () => {
            const resultSnapshot = await controller.consumeReset(request);
            const result = resultSnapshot.accounts.find(candidate => candidate.accountLabel === account.accountLabel)?.resetResult;
            if (result && result !== 'unknown' && result !== 'pending' && result !== 'account_changed') {
                controller.pendingResets.clear(account.accountLabel);
                setPendingReset(undefined);
            }
            notifyHub(result === 'reset' ? 'success' : 'warning', 'resetResult', resetMessages[result ?? 'unknown']);
            setResetCard('');
            return resultSnapshot;
        });
    };
    const deleteAccount = async () => {
        if (!(await run(() => controller.deleteAccount(account.accountLabel)))) return;
        setDeleteModalOpen(false);
        onClose();
    };
    const resetStatus = pendingReset && account.resetResult !== 'account_changed' ? 'pending' : account.resetResult;
    const resetResult = resetStatus ? text(resetMessages[resetStatus]) : '';
    return {
        settingsRef,
        modelListRef,
        labelId: identity.labelId,
        modelModalOpen,
        deleteModalOpen,
        renameOpen,
        identity,
        draft,
        duplicateIds,
        canSaveModels,
        usageFailed,
        busy,
        resetCard,
        pendingReset,
        resetResult,
        openRename,
        cancelRename,
        closeModels() {
            if (busy) return;
            setModelModalOpen(false);
        },
        lastEnabledId: enabled.length === 1 ? enabled[0]?.id : undefined,
        setDeleteModalOpen,
        setResetCard,
        updateModel,
        moveModel,
        saveRename,
        openModels,
        saveModels,
        confirmReset,
        deleteAccount,
        refreshCatalog,
        refreshUsage
    };
}
