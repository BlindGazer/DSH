import { Button, CollectionAddButton, type DshTranslate, IconButton, Modal, RadioCardGroup, TextField } from '@kalex/dsh-core';
import { QRCodeSVG } from 'qrcode.react';
import type { AuthMethod } from '../../../shared/accounts.ts';
import type { OpenAICodexText } from '../../../shared/constants/localizations/OpenAICodexLocalization.ts';
import { TestId } from '../../../shared/constants/testId.ts';
import type { AccountSnapshot } from '../../../shared/remote.ts';
import { AccountIdentityFields } from './AccountIdentityFields.tsx';
import { CodexLoginProgress } from './CodexLoginProgress.tsx';
import styles from './codexStyles.module.scss';
import { useCodexSettingsPanel } from './hooks/useCodexSettingsPanel.ts';
import type { OpenAICodexController } from './openAICodexRuntime.ts';
export interface CodexSettingsPanelProps {
    readonly controller: OpenAICodexController;
    readonly text: DshTranslate<OpenAICodexText>;
    readonly reauthenticateAccount?: Pick<AccountSnapshot, 'accountLabel' | 'authMethod'>;
    readonly onReauthenticationClose?: () => void;
}
export function CodexSettingsPanel({ controller, text, reauthenticateAccount, onReauthenticationClose }: CodexSettingsPanelProps) {
    const panel = useCodexSettingsPanel(controller, text, reauthenticateAccount, onReauthenticationClose);
    const uri = panel.snapshot?.verificationUri;
    const verification =
        panel.snapshot?.status === 'waiting' && uri ? (
            <>
                <div className={styles.verificationLink}>
                    <a href={uri} target="_blank" rel="noreferrer">
                        {text('openVerification')}
                    </a>
                    <IconButton tooltip={text('copyVerificationLink')} onClick={() => void panel.copyVerificationLink()}>
                        <span className={styles.copyIcon} />
                    </IconButton>
                    <span>{panel.copyFeedback}</span>
                </div>
                <p>{text('scanVerification')}</p>
                <QRCodeSVG value={uri} size={256} marginSize={4} className={styles.verificationQr} />
            </>
        ) : undefined;
    return (
        <section className={styles.panel} data-testid={TestId.OpenAIHub.Settings}>
            {panel.state.status === 'error' && !panel.snapshot ? (
                <div className={styles.card}>
                    <p>{text('usageError')}</p>
                </div>
            ) : undefined}
            {panel.signingIn && !panel.loginOpen ? <CodexLoginProgress text={text} /> : undefined}
            {panel.snapshot?.status === 'waiting' && !panel.signingIn && !panel.loginOpen ? (
                <div className={styles.card}>
                    <p>{text('waiting')}</p>
                    <code data-testid={TestId.OpenAIHub.DeviceCode}>{panel.snapshot.deviceCode}</code>
                    {verification}
                </div>
            ) : undefined}
            {panel.snapshot?.status === 'error' && !panel.snapshot.loginErrors && !panel.loginOpen ? (
                <div className={styles.card}>
                    <p>{panel.snapshotLoginError}</p>
                </div>
            ) : undefined}
            <div data-add-account>
                <CollectionAddButton onClick={panel.openLogin}>
                    {panel.snapshot && panel.snapshot.accounts.length > 1
                        ? text('addAccountWithCount', { count: panel.snapshot.accounts.length })
                        : text('addAccount')}
                </CollectionAddButton>
            </div>
            <Modal
                open={panel.loginOpen}
                initialFocus="dialog"
                onClose={panel.closeLogin}
                title={panel.isReauthentication ? `${text('signIn')}: ${panel.accountName}` : text('addAccountDialog')}
                closeLabel={text('close')}
                cardClassName={`${styles.modalCard} ${styles.loginCard}`}
                headerClassName={styles.modalHeader}
                bodyClassName={styles.modalContent}>
                <div className={styles.modalBody}>
                    {panel.signingIn ? (
                        <CodexLoginProgress text={text} />
                    ) : panel.snapshot?.status === 'waiting' ? (
                        <>
                            <div className={styles.card}>
                                <p>{text('waiting')}</p>
                                {panel.snapshot.deviceCode ? (
                                    <code data-testid={TestId.OpenAIHub.DeviceCode}>{panel.snapshot.deviceCode}</code>
                                ) : undefined}
                                {verification}
                            </div>
                            {panel.snapshot.callbackUrlRequested ? (
                                <div className={styles.card}>
                                    <label htmlFor={panel.labelId}>{text('manualCallbackLabel')}</label>
                                    <p>{text('manualCallbackHint')}</p>
                                    <TextField
                                        type="url"
                                        id={panel.labelId}
                                        value={panel.callbackUrl}
                                        maxLength={4096}
                                        autoComplete="off"
                                        spellCheck={false}
                                        placeholder={text('callbackPlaceholder')}
                                        onChange={panel.setCallbackUrl}
                                        error={panel.callbackError}
                                    />
                                </div>
                            ) : undefined}
                        </>
                    ) : panel.snapshot?.status === 'error' && panel.retryAvailable ? null : panel.loginStarted &&
                      panel.snapshot?.status === 'done' &&
                      !panel.busy ? (
                        <p>{text('connected')}</p>
                    ) : panel.isReauthentication ? (
                        <div className={styles.card}>
                            <p>{text('reauthenticateHint', { account: panel.accountName })}</p>
                        </div>
                    ) : (
                        <>
                            <AccountIdentityFields identity={panel.identity} text={text} disabled={panel.busy} requireProviderId />
                            <RadioCardGroup<AuthMethod>
                                layout="vertical"
                                name={`${panel.labelId}-auth-method`}
                                label={text('authMethod')}
                                value={panel.authMethod}
                                disabled={panel.busy}
                                options={[
                                    { value: 'device-code', label: text('deviceCode'), description: text('deviceCodeDescription') },
                                    { value: 'browser-oauth', label: text('browserOAuth'), description: text('browserOAuthDescription') }
                                ]}
                                onChange={panel.setAuthMethod}
                            />
                            {panel.snapshot?.accounts.some(account => account.authMethod === panel.authMethod) ? (
                                <p>{text('duplicateAccountHint')}</p>
                            ) : undefined}
                        </>
                    )}
                    {panel.loginError ? (
                        <div className={styles.loginError}>
                            <p>{panel.loginError}</p>
                            <div className={styles.actionsLeft}>
                                <Button onClick={() => void panel.copyError()}>{text('copyLoginError')}</Button>
                                <Button onClick={panel.dismissError}>{text('close')}</Button>
                                <span>{panel.copyFeedback}</span>
                            </div>
                        </div>
                    ) : undefined}
                </div>
                <div className={styles.modalFooter}>
                    <div className={styles.actionsRight}>
                        <Button onClick={panel.closeLogin}>
                            {text(panel.loginStarted && panel.snapshot?.status === 'done' && !panel.busy ? 'close' : 'cancel')}
                        </Button>
                        {panel.signingIn ? undefined : panel.retryAvailable ? (
                            <Button
                                data-testid={TestId.OpenAIHub.Login}
                                variant="primary"
                                disabled={panel.busy}
                                onClick={() => void panel.retryLogin()}>
                                {panel.busy ? text('working') : text('retry')}
                            </Button>
                        ) : panel.snapshot?.status === 'waiting' && panel.snapshot.callbackUrlRequested ? (
                            <Button
                                data-testid={TestId.OpenAIHub.Login}
                                variant="primary"
                                disabled={panel.busy || !panel.callbackUrl.trim()}
                                onClick={() => void panel.submitCallbackUrl()}>
                                {panel.busy ? text('callbackSubmitting') : text('submitCallback')}
                            </Button>
                        ) : panel.snapshot?.status === 'waiting' ||
                          (panel.loginStarted && panel.snapshot?.status === 'done' && !panel.busy) ? undefined : (
                            <Button
                                data-testid={TestId.OpenAIHub.Login}
                                variant="primary"
                                disabled={panel.busy || (!panel.isReauthentication && panel.identity.invalid)}
                                onClick={() => void panel.startLogin()}>
                                {panel.busy ? text('working') : text(panel.isReauthentication ? 'signIn' : 'login')}
                            </Button>
                        )}
                    </div>
                </div>
            </Modal>
        </section>
    );
}
