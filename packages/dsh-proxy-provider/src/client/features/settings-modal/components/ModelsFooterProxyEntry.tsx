import { Button, type DshLocalizedSlotProps, useEffectiveTheme } from '@kalex/dsh-core';
import { ProxyTestId } from '../../../../shared/constants/testId.ts';
import { proxyStore, useProxyStore } from '../../../app/proxyStore.ts';
import { proxyClasses } from '../../../app/proxyStyles.ts';
import type { FileTransfer } from '../../import-export/hooks/useImportExportHandlers.ts';
import { openModelSettings, useModelsModal } from '../hooks/useSettingsActions.ts';
import { ProxySettings } from './ProxySettings.tsx';

interface ModelsFooterProxyEntryProps extends DshLocalizedSlotProps {
    readonly active: string;
    readonly files?: FileTransfer;
}

export function ModelsFooterProxyEntry({ t, active, files }: ModelsFooterProxyEntryProps) {
    const effectiveTheme = useEffectiveTheme();
    const format = new Intl.NumberFormat(active);
    const snap = useProxyStore();
    const footer = useModelsModal(snap.modalOpen === 'models');
    const profilesCount = snap.config.profiles.length;
    const activeCount = Object.values(snap.config.providerBindings).filter(Boolean).length;
    const conflictsCount = snap.conflicts.length;
    return (
        <div className="dsh-core-root" data-theme={effectiveTheme}>
            <div ref={footer} className={proxyClasses('footerRow')} data-testid={ProxyTestId.FooterBar}>
                <Button onClick={() => openModelSettings()}>{t('Proxy settings')}</Button>
                <span className={proxyClasses('hostSub')}>
                    {snap.error === 'proxyOwnerRequired'
                        ? t('proxyOwnerRequired')
                        : t('summary', { profiles: format.format(profilesCount), providers: format.format(activeCount) })}
                </span>
                {conflictsCount > 0 && (
                    <span className={proxyClasses('badge', 'badgeWarn')}>
                        {t('conflictCount', { count: format.format(conflictsCount) })}
                    </span>
                )}
            </div>
            {snap.modalOpen === 'models' && (
                <ProxySettings
                    key={proxyStore.lifetime}
                    snap={snap}
                    active={active}
                    t={t}
                    files={files}
                    onClose={() => proxyStore.publish({ modalOpen: false })}
                />
            )}
        </div>
    );
}
