import { Button, Checkbox, type DshLocalizedSlotProps, Modal, Spinner, TextField } from '@kalex/dsh-core';
import { useId } from 'react';
import { proxyClasses } from '../../../app/proxyStyles.ts';
import { ProxyHint } from '../../../components/common/ProxyHint.tsx';
import type { ImportExportHandlersState } from '../hooks/useImportExportHandlers.ts';

export interface ImportExportSectionProps extends DshLocalizedSlotProps {
    readonly io: ImportExportHandlersState;
    readonly busy: boolean;
}

export function ImportExportSection({ t, io, busy }: ImportExportSectionProps) {
    const { importing, exportOpen, password, withCredentials, error, passwordError } = io;
    const credentialsId = useId();
    const passwordId = useId();
    const title = t(importing ? 'Import settings' : 'Export settings');
    return (
        <Modal
            open={importing || exportOpen}
            onClose={io.reset}
            closeLabel={t('Close')}
            closeDisabled={busy}
            aria-label={title}
            title={<h2 className={proxyClasses('title')}>{title}</h2>}
            cardClassName={proxyClasses('confirm')}
            headerClassName={proxyClasses('modalHeader')}
            bodyClassName={proxyClasses('modalBody')}
            footerClassName={proxyClasses('promptActions')}
            footer={
                <>
                    {busy && <Spinner size="small" />}
                    <Button disabled={busy} onClick={io.reset}>
                        {t('Cancel')}
                    </Button>
                    {importing && (
                        <Button disabled={busy} onClick={() => io.confirmImport(true)}>
                            {t('Import Without Credentials')}
                        </Button>
                    )}
                    <Button disabled={busy} variant="primary" onClick={importing ? () => io.confirmImport(false) : io.confirmExport}>
                        {t(importing ? 'Decrypt & Import' : 'Download Export')}
                    </Button>
                </>
            }>
            <div className={proxyClasses('section')}>
                {importing ? (
                    <>
                        <ProxyHint>{t('Encrypted Credentials Detected in Import File')}</ProxyHint>
                        {error && <div className={proxyClasses('alert', 'alertError')}>{t(error)}</div>}
                    </>
                ) : (
                    <>
                        <span>
                            {t(
                                withCredentials
                                    ? 'Enter a password to encrypt login & password (AES-256-GCM) so they can be imported on another computer:'
                                    : 'Profiles and routes without credentials.'
                            )}
                        </span>
                        <label htmlFor={credentialsId} className={proxyClasses('tools')}>
                            <Checkbox id={credentialsId} checked={withCredentials} onChange={io.setWithCredentials} disabled={busy} />
                            {t('Include encrypted credentials')}
                        </label>
                    </>
                )}
                {(importing || withCredentials) && (
                    <label htmlFor={passwordId} className={proxyClasses('field')}>
                        {t(importing ? 'File password' : 'Encryption password')}
                        <TextField
                            id={passwordId}
                            error={passwordError ? t(passwordError) : undefined}
                            value={password}
                            onChange={io.setPassword}
                            type="password"
                            autoComplete="new-password"
                            disabled={busy}
                        />
                    </label>
                )}
            </div>
        </Modal>
    );
}
