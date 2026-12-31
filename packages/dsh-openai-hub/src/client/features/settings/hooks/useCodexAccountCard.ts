import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { accountName } from '../../../../shared/accountIdentity.ts';
import { duplicateModelIds, reconcileModels } from '../../../../shared/accounts.ts';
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
    onRenamed: (previousLabel: string, newLabel: string) => void,
    onClose: () => void
) {
    const identity = useAccountIdentity(accounts, account);
    const [deleteModalOpen, setDeleteModalOpen] = useState(false);
    const [renameOpen, setRenameOpen] = useState(false);
    const [modelEdits, setModelEdits] = useState<readonly ModelChoice[]>();
    const modelModalOpen = modelEdits !== undefined;
    // Правки и порядок важнее снимка, но состав списка определяет последний ответ каталога.
    const draft = useMemo(
        () =>
            modelEdits
                ? reconcileModels(
                      [...modelEdits, ...account.models],
                      account.models.map(model => model.id)
                  )
                : [],
        [modelEdits, account.models]
    );
    const [usageFailed, setUsageFailed] = useState(false),
        [busy, setBusy] = useState(false),
        [confirmation, setConfirmation] = useState<Pick<ResetRequest, 'creditId' | 'resetScope'>>();
    const [storedReset, setPendingReset] = useState(() => controller.pendingResets.get(account.accountLabel));
    const pendingReset = storedReset?.resetScope === account.resetScope ? storedReset : undefined;
    const resetCard = confirmation && confirmation.resetScope === account.resetScope ? confirmation.creditId : '';
    const setResetCard = (creditId: string) => setConfirmation(creditId ? { creditId, resetScope: account.resetScope } : undefined);
    const [selectedCard, setSelectedCard] = useState('');
    const currentCard =
        pendingReset?.creditId ?? (account.resetCards.some(card => card.id === selectedCard) ? selectedCard : account.resetCards[0]?.id);
    const rememberAction = useHubActionFocus(busy);
    const settingsRef = useRef<HTMLElement>(null);
    const modelListRef = useRef<HTMLUListElement>(null);
    const movedModel = useRef<string>('');
    const opener = useRef('');
    // Вложенные действия заменяют содержимое окна, поэтому прежней кнопки уже нет в DOM.
    useLayoutEffect(() => {
        const action = renameOpen ? 'rename' : modelModalOpen ? 'models' : deleteModalOpen ? 'delete' : resetCard ? 'reset' : '';
        if (action) opener.current = action;
        else if (opener.current && !busy) {
            const target = [...(settingsRef.current?.querySelectorAll<HTMLElement>('[data-action]') ?? [])].find(
                item => item.dataset.action === opener.current
            );
            const button = target?.querySelector<HTMLButtonElement>('button:not(:disabled)');
            (button ?? settingsRef.current?.querySelector<HTMLButtonElement>('[data-action="quota"] button'))?.focus();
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
                    setRenameOpen(false);
                },
                displayName
            )
        );
    };
    const refreshCatalog = () => run(() => controller.refreshCatalog(account.accountLabel, 'manual'));
    const refreshUsage = async () => {
        const completed = await run(async () => {
            const result = await controller.refreshUsage(account.accountLabel);
            setUsageFailed(!result.accounts.some(item => item.accountLabel === account.accountLabel && item.usageStatus === 'ready'));
            return result;
        });
        if (!completed) setUsageFailed(true);
    };
    const [rejectedIds, setRejectedIds] = useState<readonly string[]>([]);
    const duplicateIds = duplicateModelIds(draft);
    for (const id of rejectedIds) duplicateIds.add(id);
    const enabled = draft.filter(model => model.enabled);
    const canSaveModels = !busy && !duplicateIds.size && enabled.length > 0;
    const openModels = () => {
        setRejectedIds([]);
        setModelEdits([]);
    };
    const updateModel = (index: number, patch: Partial<ModelChoice>) => {
        const model = draft[index];
        if (patch.name !== undefined && model && rejectedIds.includes(model.id)) setRejectedIds([]);
        setModelEdits(draft.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row)));
    };
    const moveModel = (fromIndex: number, toIndex: number) => {
        const model = draft[fromIndex];
        if (busy || !model || !draft[toIndex] || fromIndex === toIndex) return;
        movedModel.current = model.id;
        setModelEdits(draft.toSpliced(fromIndex, 1).toSpliced(toIndex, 0, model));
    };
    const saveModels = async () => {
        if (!canSaveModels) return;
        await run(async () => {
            const result = await controller.saveModels(account.accountLabel, draft);
            if (result.duplicateModelIds?.length) setRejectedIds(result.duplicateModelIds);
            else setModelEdits(undefined);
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
            resetScope: account.resetScope,
            creditId: resetCard,
            idempotencyKey: crypto.randomUUID(),
            confirmed: true
        };
        controller.pendingResets.set(request);
        setPendingReset(request);
        await run(async () => {
            const resultSnapshot = await controller.consumeReset(request);
            const result =
                resultSnapshot.resetOutcome ??
                resultSnapshot.accounts.find(candidate => candidate.accountLabel === account.accountLabel)?.resetResult;
            // Даже неопределённый ответ старой записи нельзя повторять для нового аккаунта под той же меткой.
            if (resultSnapshot.resetOutcome || (result && result !== 'unknown' && result !== 'pending')) {
                if (controller.pendingResets.get(account.accountLabel)?.idempotencyKey === request.idempotencyKey)
                    controller.pendingResets.clear(account.accountLabel);
                setPendingReset(undefined);
            }
            const severity = result === 'reset' ? 'success' : result === 'nothing_to_reset' ? 'info' : 'warning';
            const changedWithNoResult = resultSnapshot.resetOutcome === 'unknown' || resultSnapshot.resetOutcome === 'pending';
            notifyHub(severity, changedWithNoResult ? 'resetUnknownChanged' : resetMessages[result ?? 'unknown'], accountName(account));
            setResetCard('');
            return resultSnapshot;
        });
    };
    const deleteAccount = async () => {
        if (!(await run(() => controller.deleteAccount(account.accountLabel)))) return;
        setDeleteModalOpen(false);
        onClose();
    };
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
        currentCard,
        setSelectedCard,
        pendingReset,
        openRename,
        cancelRename,
        closeModels() {
            if (busy) return;
            setModelEdits(undefined);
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
