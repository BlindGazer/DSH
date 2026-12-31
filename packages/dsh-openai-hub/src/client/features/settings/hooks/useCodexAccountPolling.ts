import { useEffect, useRef } from 'react';
import { accountName } from '../../../../shared/accountIdentity.ts';
import type { AccountSnapshot } from '../../../../shared/remote.ts';
import { notifyHub } from '../notifyHub.ts';
import type { OpenAICodexController } from '../openAICodexRuntime.ts';
import { retainQuotaPolling } from '../quotaPolling.ts';
import { useHubActionFocus } from './useHubActionFocus.ts';

export function useQuotaToggle(account: AccountSnapshot, controller: OpenAICodexController, busy: boolean) {
    // Отклик соседней записи не снимает блокировку этого переключателя.
    const { panel, polling } = controller.session;
    const rememberAction = useHubActionFocus(busy);
    const change = async (checked: boolean) => {
        const label = account.accountLabel;
        const { toggles } = panel.getSnapshot();
        if (toggles.has(label)) return;
        rememberAction();
        panel.update({ toggles: new Set(toggles).add(label) });
        const request = checked && document.visibilityState === 'visible';
        try {
            const result = await controller.updateAccount(label, label, checked, snapshot => {
                if (
                    request &&
                    !snapshot.accountErrors &&
                    snapshot.accounts.some(item => item.accountLabel === label && item.autoRefreshLimits)
                )
                    polling.requestOnEnable(label);
            });
            if (result.accountErrors) notifyHub('error', 'autoRefreshFailed', accountName(account));
        } catch {
            // Об отказе транспорта уже сообщил контроллер.
        } finally {
            const remaining = new Set(panel.getSnapshot().toggles);
            remaining.delete(label);
            panel.update({ toggles: remaining });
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
