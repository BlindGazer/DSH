import { Button, type DshActiveLocale, type DshTranslate, Spinner, useEffectiveTheme } from '@kalex/dsh-core';
import type { OpenAICodexText } from '../../../shared/constants/localizations/OpenAICodexLocalization.ts';
import { TestId } from '../../../shared/constants/testId.ts';
import { CodexModelsAccountEntry } from './CodexModelsAccountEntry.tsx';
import { CodexSettingsPanel } from './CodexSettingsPanel.tsx';
import styles from './codexFooterStyles.module.scss';
import { useCodexModelsFooterEntry } from './hooks/useCodexModelsFooterEntry.ts';
import type { OpenAICodexController } from './openAICodexRuntime.ts';
export interface CodexModelsFooterEntryProps {
    readonly models?: boolean;
    readonly controller: OpenAICodexController;
    readonly locale: DshActiveLocale;
    readonly text: DshTranslate<OpenAICodexText>;
}
export function CodexModelsFooterEntry({ controller, locale, text, models = true }: CodexModelsFooterEntryProps) {
    const theme = useEffectiveTheme();
    const panel = useCodexModelsFooterEntry(controller);
    return (
        <div
            ref={panel.footerRef}
            className={`dsh-core-root ${styles.footer}${models ? ` ${styles.models}` : ''}`}
            data-theme={theme}
            data-testid={TestId.OpenAIHub.ModelsFooter}>
            {panel.check === 'pending' ? (
                <div className={styles.check} role="status" data-testid={TestId.OpenAIHub.Loading}>
                    <Spinner />
                    <span>{text(panel.state.snapshot ? 'checkingAccounts' : 'footerLoading')}</span>
                </div>
            ) : panel.check === 'failed' ? (
                <div className={styles.check} role="alert">
                    <span>{text(panel.state.snapshot ? 'checkAccountsFailed' : 'loadAccountsFailed')}</span>
                    <Button onClick={() => void panel.retry()}>{text('retry')}</Button>
                </div>
            ) : (
                <>
                    {panel.accounts.map(account => (
                        <CodexModelsAccountEntry
                            key={account.accountLabel}
                            account={account}
                            accounts={panel.accounts}
                            controller={controller}
                            locale={locale}
                            text={text}
                            open={panel.openAccountLabel === account.accountLabel && !panel.reauthenticateAccount}
                            quotaPending={panel.toggles.has(account.accountLabel)}
                            accountActionPending={panel.accountActionPendingLabel === account.accountLabel}
                            deleteConfirmOpen={panel.deleteConfirmLabel === account.accountLabel}
                            reauthenticationPending={panel.reauthenticateAccount?.accountLabel === account.accountLabel}
                            onSignIn={() => panel.reauthenticate(account)}
                            onDelete={() => panel.requestDeleteAccount(account.accountLabel)}
                            onCancelDelete={panel.cancelDeleteAccount}
                            onConfirmDelete={() => void panel.confirmDeleteAccount(account.accountLabel)}
                            onRenamed={panel.onAccountRenamed}
                            onOpen={() => panel.openAccount(account)}
                            onClose={panel.closeAccount}
                        />
                    ))}
                    <CodexSettingsPanel
                        controller={controller}
                        state={panel.state}
                        active={panel.active}
                        onActivate={panel.activate}
                        text={text}
                        {...(panel.reauthenticateAccount ? { reauthenticateAccount: panel.reauthenticateAccount } : {})}
                        onReauthenticationClose={panel.clearReauthenticate}
                    />
                </>
            )}
        </div>
    );
}
