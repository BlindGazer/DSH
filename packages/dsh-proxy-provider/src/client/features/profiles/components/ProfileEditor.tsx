import { Button, type DshLocalizedSlotProps, Spinner, SwitchControl, TextField, ThemedSelect } from '@kalex/dsh-core';
import { useId } from 'react';
import { DEFAULT_TEST_URL } from '../../../../shared/constants/endpoints.ts';
import { ProxyTestId } from '../../../../shared/constants/testId.ts';
import type { ProfileDraft, ProxyProtocol } from '../../../../shared/models/ProxyModels.ts';
import { sanitizeHostInput } from '../../../../shared/utils/hostUtils.ts';
import { proxyClasses } from '../../../app/proxyStyles.ts';
import { ProxyHint } from '../../../components/common/ProxyHint.tsx';
import type { ProfileActionsState } from '../hooks/useProfileActions.ts';
import { ProfileCredentialsFields } from './ProfileCredentialsFields.tsx';

export interface ProfileEditorProps extends DshLocalizedSlotProps {
    readonly active: string;
    readonly editingDraft: ProfileDraft;
    readonly actions: ProfileActionsState;
}

export function ProfileEditor({ t, active, editingDraft, actions }: ProfileEditorProps) {
    const {
        isNewDraft,
        dirty,
        formError,
        setEditingDraft,
        showPassword,
        setShowPassword,
        testUrl,
        setTestUrl,
        testing,
        handleRunTest,
        testResult,
        cancelEditProfile,
        save,
        saving,
        busy
    } = actions;
    const protocolId = useId();
    const nameId = useId();
    const hostId = useId();
    const portId = useId();
    const tlsId = useId();
    const authId = useId();
    const testUrlId = useId();
    const numberFormat = new Intl.NumberFormat(active);
    const urlError = formError === 'url' ? t('testInvalidUrl') : undefined;
    return (
        <div className={proxyClasses('form')} data-testid={ProxyTestId.Editor}>
            <div className={proxyClasses('sectionHead')} ref={actions.editorHead}>
                <h3 className={proxyClasses('sectionTitle')}>{t(isNewDraft ? 'New profile' : 'Edit profile')}</h3>
                {dirty && <span className={proxyClasses('badge')}>{t('Unsaved')}</span>}
            </div>
            {(actions.missingProfile || actions.deleteBlocked) && (
                <div className={proxyClasses('alert', 'alertWarn')}>
                    {t(actions.missingProfile ? 'This profile no longer exists.' : 'Save or cancel edits before deleting.')}
                </div>
            )}
            <div className={proxyClasses('grid')}>
                <label htmlFor={nameId} className={proxyClasses('field')}>
                    {t('Profile name')}
                    <TextField
                        id={nameId}
                        error={formError === 'name' ? t('Profile Name is required.') : undefined}
                        disabled={busy}
                        value={editingDraft.name}
                        placeholder={t('e.g. Corporate Proxy')}
                        onChange={name => setEditingDraft({ ...editingDraft, name })}
                    />
                </label>
                <div className={proxyClasses('field')}>
                    <label htmlFor={protocolId}>{t('Protocol')}</label>
                    <ThemedSelect<ProxyProtocol>
                        id={protocolId}
                        fullWidth
                        disabled={busy}
                        value={editingDraft.protocol}
                        options={[
                            { value: 'http', label: 'HTTP' },
                            { value: 'https', label: 'HTTPS' },
                            { value: 'socks5', label: 'SOCKS5' }
                        ]}
                        onChange={protocol => setEditingDraft({ ...editingDraft, protocol })}
                        showCheckmark
                    />
                </div>
                <label htmlFor={hostId} className={proxyClasses('field')}>
                    {t('Proxy host')}
                    <TextField
                        id={hostId}
                        error={formError === 'host' ? t('Valid proxy Host (IP or domain without scheme) is required.') : undefined}
                        disabled={busy}
                        placeholder={t('proxy.corp.local or 127.0.0.1')}
                        value={editingDraft.host}
                        onChange={host => setEditingDraft({ ...editingDraft, host: sanitizeHostInput(host) })}
                    />
                </label>
                <label htmlFor={portId} className={proxyClasses('field')}>
                    {t('Port (1–65535)')}
                    <TextField
                        id={portId}
                        error={formError === 'port' ? t('Port must be an integer between 1 and 65535.') : undefined}
                        disabled={busy}
                        type="number"
                        min={1}
                        max={65535}
                        placeholder="8080"
                        value={editingDraft.port}
                        onChange={port => setEditingDraft({ ...editingDraft, port })}
                    />
                </label>
            </div>
            <div className={proxyClasses('list')}>
                <div className={proxyClasses('row', 'switchRow')}>
                    <label htmlFor={tlsId}>{t('Verify TLS certificates')}</label>
                    <SwitchControl
                        id={tlsId}
                        disabled={busy}
                        checked={!editingDraft.ignoreSslErrors}
                        onChange={verify => setEditingDraft({ ...editingDraft, ignoreSslErrors: !verify })}
                    />
                </div>
                <div className={proxyClasses('row', 'switchRow')}>
                    <label htmlFor={authId}>{t('Authentication')}</label>
                    <SwitchControl
                        id={authId}
                        disabled={busy}
                        checked={editingDraft.authEnabled}
                        onChange={authEnabled => setEditingDraft({ ...editingDraft, authEnabled })}
                    />
                </div>
            </div>
            {editingDraft.authEnabled && (
                <ProfileCredentialsFields
                    t={t}
                    disabled={busy}
                    editingDraft={editingDraft}
                    setEditingDraft={setEditingDraft}
                    showPassword={showPassword}
                    setShowPassword={setShowPassword}
                />
            )}
            <div className={proxyClasses('section')}>
                <label htmlFor={testUrlId} className={proxyClasses('field')}>
                    {t('testUrl')}
                    <TextField
                        id={testUrlId}
                        error={
                            urlError && testResult?.tcpOk
                                ? t('testHttpFailure', { error: urlError, tcp: numberFormat.format(testResult.tcpLatencyMs ?? 0) })
                                : urlError
                        }
                        disabled={busy}
                        type="url"
                        placeholder={DEFAULT_TEST_URL}
                        value={testUrl}
                        onChange={setTestUrl}
                    />
                </label>
                <div className={proxyClasses('sectionHead')}>
                    <Button disabled={busy} onClick={() => void handleRunTest()}>
                        {testing && <Spinner />}
                        {t(testing ? 'Testing connection' : 'Test connection')}
                    </Button>
                    <span className={proxyClasses('hostSub')}>{t('Shared by all profiles. Testing does not change routes.')}</span>
                </div>
                {testResult &&
                    !formError &&
                    (testResult.ok ? (
                        <div className={proxyClasses('alert', 'alertOk')}>
                            {t('testSuccess', {
                                tcp: numberFormat.format(testResult.tcpLatencyMs ?? 0),
                                status: testResult.status ?? 'OK',
                                http: numberFormat.format(testResult.latencyMs ?? 0)
                            })}
                        </div>
                    ) : (
                        <ProxyHint warning>
                            {t(testResult.tcpOk ? 'testHttpFailure' : 'testFailure', {
                                error: t(testResult.failureReason ?? 'testRequestFailed', {
                                    ...(testResult.status === undefined ? {} : { status: testResult.status }),
                                    ...(testResult.tcpTimeoutMs === undefined
                                        ? {}
                                        : { timeout: numberFormat.format(testResult.tcpTimeoutMs) })
                                }),
                                tcp: numberFormat.format(testResult.tcpLatencyMs ?? 0)
                            })}
                        </ProxyHint>
                    ))}
            </div>
            <div className={proxyClasses('toolsEnd')}>
                <Button disabled={busy} onClick={cancelEditProfile}>
                    {t('Cancel')}
                </Button>
                <Button variant="primary" disabled={busy || !dirty || actions.missingProfile} onClick={() => void save()}>
                    {t(saving ? 'Saving' : 'Save')}
                </Button>
            </div>
        </div>
    );
}
