import type { DshLocalizedSlotProps } from '@kalex/dsh-core';
import { IconButton, SettingsIcon, Spinner, ThemedSelect, Tooltip, useEffectiveTheme } from '@kalex/dsh-core';

import { ProxyTestId } from '../../../../shared/constants/testId.ts';
import { bindingProvider, hasCurrentSettings, proxyStore, useProxyStore } from '../../../app/proxyStore.ts';
import { proxyClasses } from '../../../app/proxyStyles.ts';
import { openModelSettings } from '../../settings-modal/hooks/useSettingsActions.ts';

export interface ProviderCardProxyEntryProps extends DshLocalizedSlotProps {
    readonly provider: { readonly provider: string };
    readonly configured: boolean;
    readonly keyConfigured: boolean;
}

/**
 * Компактная строка выбора профиля прокси и кнопки настроек внутри карточки провайдера DSH.
 */
export function ProviderCardProxyEntry({ provider, t }: ProviderCardProxyEntryProps) {
    const effectiveTheme = useEffectiveTheme();
    const snap = useProxyStore();
    const providerId = provider.provider;
    if (snap.loading) {
        return (
            <div
                className={`dsh-core-root ${proxyClasses('cardBar')}`}
                data-theme={effectiveTheme}
                data-testid={ProxyTestId.providerCard(providerId)}>
                <Spinner />
            </div>
        );
    }

    if (!hasCurrentSettings(snap)) {
        return (
            <div
                className={`dsh-core-root ${proxyClasses('cardBar')}`}
                data-theme={effectiveTheme}
                data-testid={ProxyTestId.providerCard(providerId)}>
                <span className={proxyClasses('alert', 'alertError')}>{t(snap.error ?? 'Failed to load proxy settings')}</span>
                {snap.error !== 'proxyOwnerRequired' && (
                    <IconButton tooltip={t('Proxy settings')} onClick={openModelSettings}>
                        <SettingsIcon />
                    </IconButton>
                )}
            </div>
        );
    }

    const profiles = snap.config?.profiles || [];
    const bindingId = snap.providers.find(row => row.id === providerId)?.bindingId ?? providerId;
    const boundProfileId = snap.config?.providerBindings?.[bindingId] || '';
    const activeProfile = profiles.find(p => p.id === boundProfileId);
    const conflict = (snap.conflicts || []).find(c => c.providers?.some(p => p.providerId === providerId));

    const dropdownOptions = [
        { value: '', label: t('Direct (No proxy)') },
        ...profiles.map(p => ({
            value: p.id,
            label: `${p.name} (${p.protocol.toUpperCase()} ${p.host}:${p.port})`
        }))
    ];

    return (
        <div
            className={`dsh-core-root ${proxyClasses('cardBar')}`}
            data-theme={effectiveTheme}
            data-testid={ProxyTestId.providerCard(providerId)}>
            <div className={proxyClasses('cardLeft')}>
                <ThemedSelect
                    fullWidth
                    disabled={Boolean(snap.writing)}
                    value={activeProfile ? activeProfile.id : ''}
                    options={dropdownOptions}
                    onChange={nextVal => {
                        proxyStore.bindProvider(providerId, nextVal || null, 'card').catch(() => {});
                    }}
                    showCheckmark={true}
                />
                {conflict ? (
                    <Tooltip
                        className={proxyClasses('cardConflict')}
                        content={t('cardConflictDetails', { host: conflict.host, profile: conflict.appliedProfileName })}
                        triggerElement="span">
                        <span className={proxyClasses('badge', 'badgeWarn')}>
                            {t('cardConflict', { host: conflict.host, profile: conflict.appliedProfileName })}
                        </span>
                    </Tooltip>
                ) : undefined}
            </div>
            {bindingProvider(snap, 'card') === providerId && <Spinner size="small" />}
            <div className={proxyClasses('cardRight')}>
                <IconButton tooltip={t('Proxy settings')} onClick={openModelSettings}>
                    <SettingsIcon />
                </IconButton>
            </div>
        </div>
    );
}
