import { type DshTranslate, Notification, useEffectiveTheme } from '@kalex/dsh-core';
import { accountName } from '../../../shared/accountIdentity.ts';
import type { OpenAICodexText } from '../../../shared/constants/localizations/OpenAICodexLocalization.ts';
import { type OpenAICodexController, useCodexState } from './openAICodexRuntime.ts';

interface CodexUsageNotificationProps {
    readonly controller: OpenAICodexController;
    readonly text: DshTranslate<OpenAICodexText>;
}
export function CodexUsageNotification({ controller, text }: CodexUsageNotificationProps) {
    const { catalogNotices, snapshot } = useCodexState(controller);
    const theme = useEffectiveTheme();
    const notice = catalogNotices?.[0];
    if (!notice) return undefined;
    const account = snapshot?.accounts.find(candidate => candidate.accountLabel === notice.accountLabel);
    return (
        <div className="dsh-core-root" data-theme={theme}>
            <Notification
                severity="error"
                title={`${accountName(account ?? notice)}: ${text('catalogError')}`}
                message={text(notice.reason)}
                copyLabel={text('copyLoginError')}
                closeLabel={text('close')}
                onClose={controller.dismissCatalogNotice}
            />
        </div>
    );
}
