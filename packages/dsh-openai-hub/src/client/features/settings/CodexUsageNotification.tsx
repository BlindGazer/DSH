import { type DshTranslate, Notification, useEffectiveTheme } from '@kalex/dsh-core';
import type { OpenAICodexText } from '../../../shared/constants/localizations/OpenAICodexLocalization.ts';
import { type OpenAICodexController, useCodexState } from './openAICodexRuntime.ts';

interface CodexUsageNotificationProps {
    readonly controller: OpenAICodexController;
    readonly text: DshTranslate<OpenAICodexText>;
}
function usageReason(reason: string, text: CodexUsageNotificationProps['text']): string {
    switch (reason) {
        case 'Usage response has missing or incomplete credit data':
            return text('usageMissingCredits');
        case 'OpenAI Codex usage response was invalid':
            return text('usageInvalidResponse');
        case 'Usage request failed':
            return text('usageNetworkFailure');
        case 'Usage authentication failed':
            return text('usageAuthFailure');
        default: {
            const status = /^OpenAI Codex usage request failed \(([1-5]\d\d)\)$/.exec(reason)?.[1];
            return status ? text('usageHttpFailure', { status }) : text('usageRemoteFailure');
        }
    }
}
export function CodexUsageNotification({ controller, text }: CodexUsageNotificationProps) {
    const { usageNotice } = useCodexState(controller);
    const theme = useEffectiveTheme();
    if (!usageNotice) return undefined;
    return (
        <div className="dsh-core-root" data-theme={theme}>
            <Notification
                severity="error"
                title={`${usageNotice.accountLabel}: ${text('usageError')}`}
                message={usageReason(usageNotice.reason, text)}
                copyLabel={text('copyLoginError')}
                closeLabel={text('close')}
                onClose={controller.dismissUsageNotice}
            />
        </div>
    );
}
