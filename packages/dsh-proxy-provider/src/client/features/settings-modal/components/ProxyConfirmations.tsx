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
    const stayLabel = useConfirmationFocus(deletion?.identity ?? Boolean(pending));
    if (!pending && !deletion) return null;
    const title = t(deletion ? 'Delete profile' : 'Unsaved changes');
    const stay = () => (deletion ? actions.cancelDelete() : void decide('stay'));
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
            headerClassName={proxyClasses('modalHeader')}
            bodyClassName={proxyClasses('modalBody')}
            footerClassName={proxyClasses('promptActions')}
            footer={
                <>
                    <Button disabled={busy} onClick={stay}>
                        <span ref={stayLabel}>{t(deletion ? 'Cancel' : 'Stay')}</span>
                    </Button>
                    <Button
                        key={deletion?.identity}
                        disabled={busy || (unavailable && (Boolean(deletion) || pending === 'import' || typeof pending === 'object'))}
                        variant="danger"
                        onClick={() => (deletion ? actions.confirmDelete() : void decide('discard'))}>
                        {deletion && busy && <Spinner size="small" />}
                        {t(deletion ? 'Delete' : 'Discard')}
                    </Button>
                    {!deletion && (
                        <Button
                            disabled={busy || unavailable || actions.missingProfile}
                            variant="primary"
                            onClick={() => void decide('save')}>
                            {t(busy ? 'Saving' : 'Save')}
                        </Button>
                    )}
                </>
            }>
            {deletion ? (
                <div className={proxyClasses('section')}>
                    {actions.assignmentsChanged && deletion.bindingIds.length > 0 && (
                        <div className={proxyClasses('alert', 'alertWarn')}>{t('deleteAssignmentsChanged')}</div>
                    )}
                    <div>
                        {deletion.bindingIds.length
                            ? t('deleteAssigned', { profile: deletion.name, providers: deletion.affectedProviders.join(', ') })
                            : t('deleteUnassigned', { profile: deletion.name })}
                    </div>
                </div>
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
