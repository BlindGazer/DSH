import { Button, Checkbox, type DshLocalizedSlotProps, TextField, ThemedSelect } from '@kalex/dsh-core';
import { useId } from 'react';

import { DEFAULT_TEST_URL } from '../../../../shared/constants/endpoints.ts';
import type { ProfileDraft, ProxyProtocol, TestConnectionResult } from '../../../../shared/models/ProxyModels.ts';
import { sanitizeHostInput } from '../../../../shared/utils/hostUtils.ts';
import { proxyClasses } from '../../../app/proxyStyles.ts';
import { ProfileCredentialsFields } from './ProfileCredentialsFields.tsx';

export interface ProfileEditorProps extends DshLocalizedSlotProps {
    readonly active: string;
    readonly editingDraft: ProfileDraft;
    readonly isNewDraft: boolean;
    readonly formError: string | null;
    readonly setEditingDraft: (next: ProfileDraft) => void;
    readonly showPassword: boolean;
    readonly setShowPassword: (next: boolean) => void;
    readonly testUrl: string;
    readonly setTestUrl: (next: string) => void;
    readonly testing: boolean;
    readonly handleRunTest: () => Promise<void>;
    readonly testResult: TestConnectionResult | null;
    readonly cancelEditProfile: () => void;
    readonly handleSaveDraft: () => Promise<void>;
    readonly saving: boolean;
}

/**
 * Форма создания и редактирования профиля прокси-сервера с двухэтапной проверкой соединения.
 */
export function ProfileEditor({
    t,
    active,
    editingDraft,
    isNewDraft,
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
    handleSaveDraft,
    saving
}: ProfileEditorProps) {
    const editorId = useId();
    const nameId = `${editorId}-name`;
    const hostId = `${editorId}-host`;
    const authId = `${editorId}-auth`;
    const sslId = `${editorId}-ssl`;
    const testUrlId = `${editorId}-test-url`;
    const numberFormat = new Intl.NumberFormat(active);
    return (
        <div className={proxyClasses('form')}>
            <div className={proxyClasses('profileEditorTitle')}>
                {isNewDraft ? t('Create Proxy Profile') : t('editProfile', { name: editingDraft.name })}
            </div>
            {formError ? <div className={proxyClasses('alert', 'alertError')}>{t(formError)}</div> : undefined}
            <div className={proxyClasses('grid')}>
                <label htmlFor={nameId} className={proxyClasses('field')}>
                    <span className={proxyClasses('label')}>{t('Profile Name')}</span>
                    <TextField
                        id={nameId}
                        placeholder={t('e.g. Corporate Proxy')}
                        value={editingDraft.name}
                        onChange={name => setEditingDraft({ ...editingDraft, name })}
                    />
                </label>
                <div className={proxyClasses('field')}>
                    <span className={proxyClasses('label')}>{t('Protocol')}</span>
                    <ThemedSelect<ProxyProtocol>
                        fullWidth={true}
                        value={editingDraft.protocol}
                        options={[
                            { value: 'http', label: 'HTTP' },
                            { value: 'https', label: 'HTTPS' },
                            { value: 'socks5', label: 'SOCKS5' }
                        ]}
                        onChange={nextProto => setEditingDraft({ ...editingDraft, protocol: nextProto })}
                        showCheckmark={true}
                    />
                </div>
                <label className={proxyClasses('field')}>
                    <span className={proxyClasses('label')}>{t('Port (1–65535)')}</span>
                    <input
                        type="number"
                        min={1}
                        max={65535}
                        className={proxyClasses('input')}
                        placeholder="8080"
                        value={editingDraft.port}
                        onChange={e => setEditingDraft({ ...editingDraft, port: e.target.value })}
                    />
                </label>
            </div>
            <label htmlFor={hostId} className={proxyClasses('field')}>
                <span className={proxyClasses('label')}>{t('Host (IP or domain, scheme stripped automatically)')}</span>
                <TextField
                    id={hostId}
                    placeholder={t('proxy.corp.local or 127.0.0.1')}
                    value={editingDraft.host}
                    onChange={host => setEditingDraft({ ...editingDraft, host: sanitizeHostInput(host) })}
                />
            </label>
            <label htmlFor={authId} className={proxyClasses('checkboxRow')}>
                <Checkbox
                    id={authId}
                    checked={editingDraft.authEnabled}
                    onChange={authEnabled => setEditingDraft({ ...editingDraft, authEnabled })}
                />
                <span>{t('Requires authentication (Basic / SOCKS5 Username & Password)')}</span>
            </label>
            {editingDraft.authEnabled ? (
                <ProfileCredentialsFields
                    t={t}
                    editingDraft={editingDraft}
                    setEditingDraft={setEditingDraft}
                    showPassword={showPassword}
                    setShowPassword={setShowPassword}
                />
            ) : undefined}
            <label htmlFor={sslId} className={proxyClasses('checkboxRow')}>
                <Checkbox
                    id={sslId}
                    checked={editingDraft.ignoreSslErrors}
                    onChange={ignoreSslErrors => setEditingDraft({ ...editingDraft, ignoreSslErrors })}
                />
                <span>{t('Ignore SSL / TLS certificate errors (rejectUnauthorized: false)')}</span>
            </label>
            <div className={proxyClasses('profileTest')}>
                <span className={proxyClasses('label')}>{t('Test Connection (5000ms TCP + HTTP check)')}</span>
                <div className={proxyClasses('profileTestRow')}>
                    <label htmlFor={testUrlId} className={proxyClasses('label')}>
                        {t('testUrl')}
                    </label>
                    <TextField
                        id={testUrlId}
                        type="url"
                        className={proxyClasses('profileTestInput')}
                        placeholder={DEFAULT_TEST_URL}
                        value={testUrl}
                        onChange={setTestUrl}
                    />
                    <Button
                        disabled={testing}
                        onClick={() => {
                            handleRunTest().catch(() => {});
                        }}>
                        {t(testing ? 'Testing...' : 'Test')}
                    </Button>
                </div>
                {testResult ? (
                    <div className={proxyClasses('alert', testResult.ok ? 'alertOk' : 'alertError')}>
                        {testResult.ok
                            ? t('testSuccess', {
                                  tcp: numberFormat.format(testResult.tcpLatencyMs ?? 0),
                                  status: testResult.status ?? 'OK',
                                  http: numberFormat.format(testResult.latencyMs ?? 0)
                              })
                            : t(testResult.tcpOk ? 'testHttpFailure' : 'testFailure', {
                                  error: t(testResult.failureReason ?? 'testRequestFailed', {
                                      ...(testResult.status === undefined ? {} : { status: testResult.status }),
                                      ...(testResult.tcpTimeoutMs === undefined
                                          ? {}
                                          : { timeout: numberFormat.format(testResult.tcpTimeoutMs) })
                                  }),
                                  tcp: numberFormat.format(testResult.tcpLatencyMs ?? 0)
                              })}
                    </div>
                ) : undefined}
            </div>
            <div className={proxyClasses('profileEditorActions')}>
                <Button onClick={cancelEditProfile}>{t('Cancel')}</Button>
                <Button
                    variant="primary"
                    disabled={saving}
                    onClick={() => {
                        handleSaveDraft().catch(() => {});
                    }}>
                    {t(saving ? 'Saving...' : 'Save Profile')}
                </Button>
            </div>
        </div>
    );
}
