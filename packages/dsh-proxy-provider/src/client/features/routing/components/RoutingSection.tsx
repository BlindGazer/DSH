import {
    CloseIcon,
    type DshLocalizedSlotProps,
    IconButton,
    Spinner,
    StatusDot,
    SwitchControl,
    TextField,
    ThemedSelect
} from '@kalex/dsh-core';
import { useId, useRef } from 'react';
import { ProxyTestId } from '../../../../shared/constants/testId.ts';
import type { DiscoveredProvider, HostConflict, SanitizedProxyProfile } from '../../../../shared/models/ProxyModels.ts';
import { proxyStore } from '../../../app/proxyStore.ts';
import { proxyClasses } from '../../../app/proxyStyles.ts';
import { getRoutingRows } from '../getRoutingRows.ts';
import { useRouteListFocus } from '../hooks/useRouteListFocus.ts';

export interface RoutingSectionProps extends DshLocalizedSlotProps {
    readonly active: string;
    readonly providers: readonly DiscoveredProvider[];
    readonly profiles: readonly SanitizedProxyProfile[];
    readonly bindings: Record<string, string | null>;
    readonly conflicts: readonly HostConflict[];
    readonly providerSearch: string;
    readonly setProviderSearch: (next: string) => void;
    readonly routableProviders: ReadonlySet<string> | null | undefined;
    readonly usedOnly: boolean;
    readonly setUsedOnly: (next: boolean) => void;
    readonly disabled: boolean;
    readonly bindingId?: string | undefined;
}

export function RoutingSection({
    providers,
    profiles,
    bindings,
    conflicts,
    providerSearch,
    setProviderSearch,
    t,
    active,
    routableProviders,
    usedOnly,
    setUsedOnly,
    bindingId,
    disabled
}: RoutingSectionProps) {
    const options = [
        { value: '', label: t('Direct (No proxy)') },
        ...profiles.map(p => ({ value: p.id, label: `${p.name} (${p.protocol.toUpperCase()} ${p.host}:${p.port})` }))
    ];
    const searching = Boolean(providerSearch.trim());
    const search = useRef<HTMLDivElement>(null);
    const filterId = useId();
    const list = useRouteListFocus();
    const loading = !searching && usedOnly && routableProviders === undefined;
    const rows = getRoutingRows(providers, profiles, bindings, providerSearch, usedOnly ? routableProviders : null);
    const format = new Intl.NumberFormat(active);
    return (
        <section className={proxyClasses('section')}>
            <div className={proxyClasses('providerHead')}>
                <h3 className={proxyClasses('sectionTitle')}>
                    {t('Routes')}
                    {!loading && bindingId && !rows.some(row => row.provider.id === bindingId) && <Spinner size="small" />}
                    {!loading && (
                        <span className={proxyClasses('count')}>
                            {t('routingCount', { shown: format.format(rows.length), total: format.format(providers.length) })}
                        </span>
                    )}
                </h3>
                {searching ? (
                    <span className={proxyClasses('scopeNote')}>{t('Searching all providers')}</span>
                ) : (
                    <span className={proxyClasses('filter')}>
                        <label htmlFor={filterId}>{t('In use only')}</label>
                        <SwitchControl
                            id={filterId}
                            checked={usedOnly && routableProviders !== null}
                            disabled={!routableProviders}
                            onChange={setUsedOnly}
                        />
                    </span>
                )}
                <div ref={search} className={proxyClasses('search')}>
                    <TextField type="search" placeholder={t('Name, ID or host')} value={providerSearch} onChange={setProviderSearch} />
                    {providerSearch && (
                        <IconButton
                            tooltip={t('Clear search')}
                            onClick={() => {
                                setProviderSearch('');
                                search.current?.querySelector('input')?.focus();
                            }}>
                            <CloseIcon />
                        </IconButton>
                    )}
                </div>
            </div>
            {routableProviders === null && !searching && (
                <div className={proxyClasses('alert', 'alertWarn')}>{t('Model catalog unavailable. Showing all providers.')}</div>
            )}
            {conflicts.length > 0 && (
                <div className={proxyClasses('alert', 'alertWarn')}>
                    <strong>{t('Domain / Host Routing Conflict Detected')}</strong>
                    {conflicts.map(c => (
                        <div key={c.host}>
                            {t('routingConflict', {
                                host: c.host,
                                providers: c.providers
                                    .map(p => `${p.providerName}: ${p.profileId === null ? t('Direct') : p.profileName}`)
                                    .join(', '),
                                profile: c.appliedProfileName
                            })}
                        </div>
                    ))}
                </div>
            )}
            {loading ? (
                <div className={proxyClasses('tools')}>
                    <Spinner />
                    {t('Loading models')}
                </div>
            ) : !rows.length ? (
                <div className={proxyClasses('hostSub')}>
                    {searching
                        ? t('noMatchingProviders', { query: providerSearch.trim() })
                        : t(
                              providers.length && usedOnly
                                  ? 'No selectable models. Turn off the filter to show all providers.'
                                  : 'No providers found.'
                          )}
                </div>
            ) : (
                <div
                    className={proxyClasses('list', 'providerList')}
                    data-testid={ProxyTestId.Routes}
                    ref={list.ref}
                    tabIndex={list.tabIndex}>
                    <div>
                        {rows.map(({ provider, boundId }) => (
                            <div key={provider.id} className={proxyClasses('row')}>
                                <div className={proxyClasses('details')}>
                                    <div className={proxyClasses('tools')}>
                                        <strong>{provider.name}</strong>
                                        {bindingId === provider.id && <Spinner size="small" />}
                                        {provider.custom && <span className={proxyClasses('badge')}>{t('Custom')}</span>}
                                        {boundId && <StatusDot title={t('Proxy profile assigned')} />}
                                    </div>
                                    <div className={proxyClasses('hostSub')}>
                                        {provider.hosts.length
                                            ? t('hosts', { hosts: provider.hosts.join(', ') })
                                            : t('providerId', { id: provider.id })}
                                    </div>
                                </div>
                                <div className={proxyClasses('routeControl')}>
                                    <ThemedSelect
                                        fullWidth
                                        value={boundId}
                                        disabled={disabled}
                                        options={options}
                                        onChange={next => void proxyStore.bindProvider(provider.id, next || null).catch(() => {})}
                                        showCheckmark
                                    />
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            )}
            <small className={proxyClasses('hostSub')}>{t('Route changes apply immediately. Search covers all providers.')}</small>
        </section>
    );
}
