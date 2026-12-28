import { Button, type DshLocalizedSlotProps, Modal, Spinner } from '@kalex/dsh-core';
import { ProxyTestId } from '../../../../shared/constants/testId.ts';
import { proxyClasses } from '../../../app/proxyStyles.ts';
import { type SettingsActions, useConfirmationFocus } from '../hooks/useSettingsActions.ts';

const destinations = {
    import: 'Before importing settings',
    close: 'Before closing settings',
    models: 'Before opening Models',
    page: 'Before opening the plugin page'
};

interface ProxyConfirmationsProps extends DshLocalizedSlotProps {
    readonly settings: SettingsActions;
    readonly unavailable: boolean;
}

export function ProxyConfirmations({ t, settings, unavailable }: ProxyConfirmationsProps) {
    const { actions, pending, decide } = settings;
    const { busy, deleteConfirmProfile: deletion } = actions;
    const stayLabel = useConfirmationFocus(Boolean(pending || deletion));
    if (!pending && !deletion) return null;
    const title = t(deletion ? 'Delete profile' : 'Unsaved changes');
    const stay = () => (deletion ? actions.setDeleteConfirmProfile(null) : void decide('stay'));
    return (
        <Modal
            open
            initialFocus="dialog"
            onClose={stay}
            closeDisabled={busy}
            closeLabel={t('Close')}
            aria-label={title}
            title={<h2 className={proxyClasses('title')}>{title}</h2>}
            cardClassName={proxyClasses('confirm')}
            footerClassName={proxyClasses('promptActions')}
            footer={
                <>
                    <Button disabled={busy} onClick={stay}>
                        <span ref={stayLabel}>{t(deletion ? 'Cancel' : 'Stay')}</span>
                    </Button>
                    <Button
                        disabled={busy || (unavailable && (Boolean(deletion) || pending === 'import' || typeof pending === 'object'))}
                        variant="danger"
                        onClick={() => (deletion ? void actions.performDeleteProfile(deletion.profile.id) : void decide('discard'))}>
                        {deletion && busy && <Spinner size="small" />}
                        {t(deletion ? 'Delete' : 'Discard')}
                    </Button>
                    {!deletion && (
                        <Button disabled={busy || unavailable} variant="primary" onClick={() => void decide('save')}>
                            {t(busy ? 'Saving' : 'Save')}
                        </Button>
                    )}
                </>
            }>
            {deletion ? (
                <div>{t('deleteAssigned', { profile: deletion.profile.name, providers: deletion.affectedProviders.join(', ') })}</div>
            ) : (
                <div data-testid={ProxyTestId.DraftPrompt}>
                    {t('draftDecision', {
                        destination: t(typeof pending === 'string' ? destinations[pending] : 'Before switching profiles'),
                        profile: actions.editingDraft?.name || t('New profile')
                    })}
                    {pending === 'import' && <p className={proxyClasses('hostSub')}>{t('Import may replace saved settings.')}</p>}
                </div>
            )}
        </Modal>
    );
}
