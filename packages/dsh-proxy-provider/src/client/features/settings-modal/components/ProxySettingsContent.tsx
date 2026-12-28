import { Button, type DshLocalizedSlotProps, Spinner } from '@kalex/dsh-core';
import { ProxyTestId } from '../../../../shared/constants/testId.ts';
import { bindingProvider, type ProxyClientSnapshot } from '../../../app/proxyStore.ts';
import { proxyClasses } from '../../../app/proxyStyles.ts';
import { ProfilesSection } from '../../profiles/components/ProfilesSection.tsx';
import { RoutingSection } from '../../routing/components/RoutingSection.tsx';
import { type SettingsActions, useActionFocus } from '../hooks/useSettingsActions.ts';

interface ProxySettingsContentProps extends DshLocalizedSlotProps {
    readonly active: string;
    readonly snap: ProxyClientSnapshot;
    readonly settings: SettingsActions;
    readonly inline: boolean;
}

export function ProxySettingsContent({ t, active, snap, settings, inline }: ProxySettingsContentProps) {
    const { actions, request, routes, io } = settings;
    const blocked = Boolean(settings.pending || settings.cancelTransition || io.importing || io.exportOpen || actions.deleteConfirmProfile);
    const focus = useActionFocus(blocked || actions.busy);
    return (
        <div className={proxyClasses('settings')} data-testid={ProxyTestId.Form} {...focus}>
            <div className={proxyClasses(inline ? 'sectionHead' : 'toolsEnd')}>
                {inline && <h2 className={proxyClasses('title')}>{t('Proxy settings')}</h2>}
                <div className={proxyClasses('tools')}>
                    {actions.refreshing && !blocked && <Spinner size="small" />}
                    {!io.sampleMode && (
                        <input
                            type="file"
                            hidden
                            ref={io.fileInputRef}
                            accept=".json,application/json"
                            onChange={event => io.handleFile(event.currentTarget)}
                        />
                    )}
                    <Button disabled={actions.busy} onClick={() => request('import')}>
                        {actions.transferring && !io.importing && !io.exportOpen ? (
                            <Spinner size="small" />
                        ) : (
                            <svg width="16" height="16" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="1.7">
                                <path d="M4 15v5h16v-5M12 3v12m-5-5 5 5 5-5" />
                            </svg>
                        )}
                        {t('Import')}
                    </Button>
                    <Button disabled={actions.busy} onClick={io.openExport}>
                        <svg width="16" height="16" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="1.7">
                            <path d="M4 15v5h16v-5M12 15V3m-5 5 5-5 5 5" />
                        </svg>
                        {t('Export')}
                    </Button>
                </div>
            </div>
            {io.error && !io.importing && !io.exportOpen && <div className={proxyClasses('alert', 'alertError')}>{t(io.error)}</div>}
            {io.chooseFile && (
                <div className={proxyClasses('tools')}>
                    <Button onClick={io.reset}>{t('Cancel')}</Button>
                    <Button variant="primary" onClick={() => request('import')}>
                        {t('Choose JSON file')}
                    </Button>
                </div>
            )}
            <ProfilesSection active={active} t={t} actions={actions} blocked={blocked} onEdit={profileId => request({ profileId })} />
            <RoutingSection
                active={active}
                t={t}
                providers={snap.providers}
                profiles={snap.config.profiles}
                bindings={snap.config.providerBindings}
                conflicts={snap.conflicts}
                routableProviders={snap.routableProviders}
                bindingId={bindingProvider(snap, 'form')}
                disabled={actions.busy}
                {...routes}
            />
        </div>
    );
}
