import { Button, type DshLocalizedSlotProps, Modal, Spinner } from '@kalex/dsh-core';
import type { ProxyClientSnapshot } from '../../../app/proxyStore.ts';
import { proxyClasses } from '../../../app/proxyStyles.ts';
import { ImportExportSection } from '../../import-export/components/ImportExportSection.tsx';
import type { FileTransfer } from '../../import-export/hooks/useImportExportHandlers.ts';
import { useSettingsActions } from '../hooks/useSettingsActions.ts';
import { ProxyConfirmations } from './ProxyConfirmations.tsx';
import { ProxySettingsContent } from './ProxySettingsContent.tsx';

interface ProxySettingsProps extends DshLocalizedSlotProps {
    readonly active: string;
    readonly snap: ProxyClientSnapshot;
    readonly onClose?: () => void;
    readonly files?: FileTransfer | undefined;
}

export function ProxySettings({ t, active, snap, onClose, files }: ProxySettingsProps) {
    const settings = useSettingsActions(snap, onClose, files);
    const denied = snap.error === 'proxyOwnerRequired';
    const { actions, io, cancelTransition } = settings;
    const unavailable = denied || snap.error === 'Failed to load proxy settings';
    const content = unavailable ? (
        <section className={proxyClasses('alert', 'alertError', 'sectionHead')} {...settings.focus}>
            <span role="alert">{t(snap.error ?? 'Failed to load proxy settings')}</span>
            {cancelTransition && <span>{t('Profile saved. Retry loading settings to continue or cancel the next action.')}</span>}
            <div className={proxyClasses('tools')}>
                {cancelTransition && <Button onClick={cancelTransition}>{t('Cancel')}</Button>}
                <Button disabled={settings.retrying} onClick={() => void settings.retry()}>
                    {settings.retrying && <Spinner size="small" />}
                    {t('Retry')}
                </Button>
            </div>
        </section>
    ) : snap.loading || (cancelTransition && actions.busy) ? (
        <div className={proxyClasses('tools')}>
            <Spinner />
            {t('Loading profiles and routes')}
            {cancelTransition && <Button onClick={cancelTransition}>{t('Cancel')}</Button>}
        </div>
    ) : (
        <ProxySettingsContent t={t} active={active} snap={snap} settings={settings} />
    );
    return (
        <>
            {onClose ? (
                <Modal
                    open
                    onClose={denied ? onClose : () => settings.request('close')}
                    closeDisabled={actions.busy}
                    aria-label={t('Proxy')}
                    title={<h2 className={proxyClasses('title')}>{t('Proxy')}</h2>}
                    closeLabel={t('Close')}
                    initialFocus="dialog"
                    cardClassName={proxyClasses('modal')}
                    headerClassName={proxyClasses('modalHeader')}
                    bodyClassName={proxyClasses('modalBody')}>
                    {content}
                </Modal>
            ) : (
                content
            )}
            {!denied && (
                <>
                    <ProxyConfirmations t={t} settings={settings} unavailable={unavailable} />
                    {!unavailable && <ImportExportSection t={t} io={io} busy={actions.busy} />}
                </>
            )}
        </>
    );
}
