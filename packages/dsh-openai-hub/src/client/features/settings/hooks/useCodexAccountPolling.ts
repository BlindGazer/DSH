import { useEffect, useRef, useState } from 'react';
import { accountName } from '../../../../shared/accountIdentity.ts';
import type { AccountSnapshot } from '../../../../shared/remote.ts';
import { notifyHub } from '../notifyHub.ts';
import type { OpenAICodexController } from '../openAICodexRuntime.ts';
import { requestMissingQuota, retainQuotaPolling } from '../quotaPolling.ts';
import { useHubActionFocus } from './useHubActionFocus.ts';

export function useQuotaToggle(account: AccountSnapshot, controller: OpenAICodexController) {
    // Отклик соседней записи не снимает блокировку этого переключателя.
    const [busy, setBusy] = useState(false);
    const rememberAction = useHubActionFocus(busy);
    const requested = useRef(false);
    const enabled = account.autoRefreshLimits && account.loggedIn;
    useEffect(() => {
        if (!enabled || !requested.current) return;
        requested.current = false;
        return requestMissingQuota(controller, account.accountLabel);
    }, [enabled, controller, account.accountLabel]);
    const change = async (checked: boolean) => {
        if (busy) return;
        rememberAction();
        setBusy(true);
        requested.current = checked && document.visibilityState === 'visible';
        try {
            const result = await controller.updateAccount(account.accountLabel, account.accountLabel, checked);
            if (result.accountErrors) {
                requested.current = false;
                notifyHub('error', 'autoRefreshLimits', 'actionFailed', accountName(account));
            }
        } catch {
            requested.current = false;
        } finally {
            setBusy(false);
        }
    };
    return { busy, change };
}

export function usageRefreshInterval(account: AccountSnapshot, selectedModel?: string): number {
    if (!selectedModel) return 300000;
    const limits = account.usageLimits.filter(
        limit =>
            limit.name === 'Codex' ||
            selectedModel.toLowerCase().includes(limit.name.toLowerCase()) ||
            limit.name.toLowerCase().includes(selectedModel.toLowerCase())
    );
    const selectedWindow = [3600, 18000, 86400].find(windowSeconds => limits.some(limit => limit.windowSeconds === windowSeconds));
    const limit = limits
        .filter(item => selectedWindow === undefined || item.windowSeconds === selectedWindow)
        .toSorted((a, b) => a.resetAt - b.resetAt)[0];
    return limit && 100 - limit.usedPercent < 25 ? 60000 : 300000;
}
export function useCodexAccountPolling(
    account: AccountSnapshot | undefined,
    controller: OpenAICodexController,
    selectedModel?: string,
    phase: 'waiting' | 'ready' | 'resumed' = 'ready'
): void {
    const delay = account ? usageRefreshInterval(account, selectedModel) : 300000;
    const label = account?.accountLabel;
    const enabled = account?.autoRefreshLimits && account.loggedIn;
    const inChat = Boolean(selectedModel);
    const disabledLabel = useRef<string | undefined>(undefined);
    const release = useRef<(() => void) | undefined>(undefined);
    useEffect(() => {
        const justEnabled = disabledLabel.current === label;
        disabledLabel.current = enabled ? undefined : label;
        // При смене интервала не оставляем текущий запрос аккаунта без подписчиков.
        const previous = release.current;
        const immediate = phase === 'resumed' ? 'resumed' : justEnabled || inChat;
        release.current =
            enabled && label ? retainQuotaPolling(controller, label, phase === 'waiting' ? undefined : delay, immediate) : undefined;
        previous?.();
    }, [controller, delay, enabled, label, inChat, phase]);
    useEffect(
        () => () => {
            release.current?.();
            release.current = undefined;
        },
        []
    );
}
