import { useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { accountName } from '../../../../shared/accountIdentity.ts';
import { duplicateModelIds, reconcileModels } from '../../../../shared/accounts.ts';
import type { AccountSnapshot, ModelChoice, OpenAICodexSnapshot, ResetRequest } from '../../../../shared/remote.ts';
import { notifyHub } from '../notifyHub.ts';
import type { OpenAICodexController } from '../openAICodexRuntime.ts';
import { useAccountIdentity } from './useAccountIdentity.ts';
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
    const editor = controller.session.account;
    const state = useSyncExternalStore(editor.subscribe, editor.getSnapshot, editor.getSnapshot);
    const { deleteModalOpen, modelEdits, rejectedIds, busy, confirmation, selectedCard, usageFailed } = state;
    const identity = useAccountIdentity(accounts, state.identity, editor.update, account);
    const renameOpen = state.identity !== undefined;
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
    const pendingReset = state.storedReset?.resetScope === account.resetScope ? state.storedReset : undefined;
    const resetCard = confirmation && confirmation.resetScope === account.resetScope ? confirmation.creditId : '';
    const setResetCard = (creditId: string) =>
        editor.update({ confirmation: creditId ? { creditId, resetScope: account.resetScope } : undefined });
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
            const next = button ?? settingsRef.current?.querySelector<HTMLButtonElement>('[data-action="quota"] button');
            next?.focus();
            // При повторной установке эффектов StrictMode окно заново получает начальный фокус.
            if (next)
                queueMicrotask(() => {
                    if (next.isConnected && next.closest('[role="dialog"]') === document.activeElement) next.focus();
                });
            opener.current = '';
        }
    }, [renameOpen, modelModalOpen, deleteModalOpen, resetCard, busy]);
    useLayoutEffect(() => {
        if (!movedModel.current) return;
        const index = draft.findIndex(model => model.id === movedModel.current);
        modelListRef.current?.children[index]?.querySelector<HTMLButtonElement>('button[data-model]')?.focus();
        movedModel.current = '';
    }, [draft]);
    const run = async (action: () => Promise<OpenAICodexSnapshot>): Promise<boolean> => {
        if (editor.getSnapshot().busy) return false;
        rememberAction();
        editor.update({ busy: true });
        try {
            await action();
            return true;
        } catch {
            return false;
        } finally {
            editor.update({ busy: false });
        }
    };
    const cancelRename = () => {
        if (busy) return;
        editor.update({ identity: undefined });
    };
    const saveRename = async () => {
        if (busy || identity.invalid) return;
        const { label, displayName } = identity;
        let saved = false;
        await run(() =>
            controller.updateAccount(
                account.accountLabel,
                label,
                account.autoRefreshLimits,
                result => {
                    if (editor !== controller.session.account) return;
                    if (result.accountErrors) return identity.reject(result.accountErrors);
                    if (!result.accounts.some(candidate => candidate.accountLabel === label && candidate.resetScope === account.resetScope))
                        return;
                    if (label !== account.accountLabel) {
                        // Переносим повтор сброса и выбор записи до монтирования карточки с новой меткой.
                        const storedReset = pendingReset && controller.pendingResets.move(pendingReset, label);
                        if (!storedReset) controller.pendingResets.clear(label);
                        editor.update({ storedReset });
                        onRenamed(account.accountLabel, label);
                    }
                    saved = true;
                },
                displayName
            )
        );
        // После смены ID новая карточка должна увидеть открытый редактор до разблокировки кнопки.
        if (saved) editor.update({ identity: undefined });
    };
    const refreshCatalog = () => run(() => controller.refreshCatalog(account.accountLabel, 'manual'));
    const refreshUsage = async () => {
        const completed = await run(async () => {
            const result = await controller.refreshUsage(account.accountLabel);
            editor.update({
                usageFailed: !result.accounts.some(item => item.accountLabel === account.accountLabel && item.usageStatus === 'ready')
            });
            return result;
        });
        if (!completed) editor.update({ usageFailed: true });
    };
    const duplicateIds = duplicateModelIds(draft);
    for (const id of rejectedIds) duplicateIds.add(id);
    const enabled = draft.filter(model => model.enabled);
    const canSaveModels = !busy && !duplicateIds.size && enabled.length > 0;
    const openModels = () => {
        editor.update({ rejectedIds: [], modelEdits: [] });
    };
    const updateModel = (index: number, patch: Partial<ModelChoice>) => {
        const model = draft[index];
        if (busy || !model) return;
        editor.update({
            rejectedIds: patch.name !== undefined && rejectedIds.includes(model.id) ? [] : rejectedIds,
            modelEdits: draft.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row))
        });
    };
    const moveModel = (fromIndex: number, toIndex: number) => {
        const model = draft[fromIndex];
        if (busy || !model || !draft[toIndex] || fromIndex === toIndex) return;
        movedModel.current = model.id;
        editor.update({ modelEdits: draft.toSpliced(fromIndex, 1).toSpliced(toIndex, 0, model) });
    };
    const saveModels = async () => {
        if (!canSaveModels) return;
        await run(async () => {
            const result = await controller.saveModels(account.accountLabel, draft);
            if (result.duplicateModelIds?.length) editor.update({ rejectedIds: result.duplicateModelIds });
            else editor.update({ modelEdits: undefined });
            return result;
        });
    };
    const confirmReset = async () => {
        if (
            editor.getSnapshot().busy ||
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
        editor.update({ storedReset: request });
        await run(async () => {
            const resultSnapshot = await controller.consumeReset(request);
            const result =
                resultSnapshot.resetOutcome ??
                resultSnapshot.accounts.find(candidate => candidate.accountLabel === account.accountLabel)?.resetResult;
            // Даже неопределённый ответ старой записи нельзя повторять для нового аккаунта под той же меткой.
            if (resultSnapshot.resetOutcome || (result && result !== 'unknown' && result !== 'pending')) {
                if (controller.pendingResets.get(account.accountLabel)?.idempotencyKey === request.idempotencyKey) {
                    controller.pendingResets.clear(account.accountLabel);
                    editor.update({ storedReset: undefined });
                }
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
        if (editor === controller.session.account) onClose();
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
        setSelectedCard: (value: string) => editor.update({ selectedCard: value }),
        pendingReset,
        openRename: identity.reset,
        cancelRename,
        closeModels() {
            if (busy) return;
            editor.update({ modelEdits: undefined });
        },
        lastEnabledId: enabled.length === 1 ? enabled[0]?.id : undefined,
        setDeleteModalOpen: (value: boolean) => editor.update({ deleteModalOpen: value }),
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
