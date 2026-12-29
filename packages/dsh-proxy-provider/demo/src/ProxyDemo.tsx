import { Button, type DshLocaleCode, type DshThemeMode, type DshTranslate, ThemedSelect } from '@kalex/dsh-core';
import { PluginPage } from '../../../dsh-core/demo/shared/PluginPage.tsx';
import { useProxyStore } from '../../src/client/app/proxyStore.ts';
import { ProviderCardProxyEntry } from '../../src/client/features/provider-card/components/ProviderCardProxyEntry.tsx';
import { ModelsFooterProxyEntry } from '../../src/client/features/settings-modal/components/ModelsFooterProxyEntry.tsx';
import { ProxySettingsPage } from '../../src/client/features/settings-modal/components/ProxySettingsPage.tsx';
import { openModelSettings } from '../../src/client/features/settings-modal/hooks/useSettingsActions.ts';
import { proxyDictionaries } from '../../src/shared/constants/localizations/ProxyLocalization.ts';
import { type createDemoBackend, failures, scenarios } from '../../test/fixtures/demoBackend.ts';
import { available, providers } from '../../test/fixtures/providers.ts';
import { demoLabels } from './constants/localizations/demo.ts';
import styles from './ProxyDemo.module.scss';
import { useDemoScenario } from './useDemoScenario.ts';

interface ProxyDemoProps {
    readonly locale: DshLocaleCode;
    readonly theme: DshThemeMode;
    readonly backend: ReturnType<typeof createDemoBackend>;
}

export function ProxyDemo({ locale, theme, backend }: ProxyDemoProps) {
    const snap = useProxyStore();
    const { scenario, select, models, showPage, showCards, files, failure, toggleFailure } = useDemoScenario(backend, snap.modalOpen);
    const labels = demoLabels[locale];
    const dictionary: Readonly<Record<string, string>> = proxyDictionaries[locale];
    const t: DshTranslate = (key, params) =>
        (dictionary[key] ?? key).replace(/\{(\w+)\}/g, (part, k: string) => String(params?.[k] ?? part));
    return (
        <div className={styles.demo} data-scheme={theme}>
            <div className={styles.tools}>
                <Button onClick={models ? showPage : openModelSettings}>{models ? labels.page : labels.models}</Button>
                {!models && <Button onClick={showCards}>{labels.cards}</Button>}
                <ThemedSelect
                    value={scenario}
                    options={scenarios.map(value => ({
                        value,
                        label: labels[value]
                    }))}
                    onChange={select}
                />
                <Button size="small" onClick={() => select('normal')}>
                    {labels.reset}
                </Button>
                <details className={styles.controls}>
                    <summary>{labels.state}</summary>
                    <p>{labels.navigation}</p>
                    <p>{labels.keyboard}</p>
                    <div className={styles.tools}>
                        <Button size="small" onClick={() => backend.refreshCatalog('empty')}>
                            {labels.none}
                        </Button>
                        <Button size="small" onClick={() => backend.refreshCatalog('error')}>
                            {labels.error}
                        </Button>
                        <Button size="small" onClick={() => backend.refreshCatalog('ready')}>
                            {labels.restore}
                        </Button>
                    </div>
                    <p>{labels.failure}</p>
                    <div className={styles.tools}>
                        {failures.map(key => (
                            <Button
                                key={key}
                                size="small"
                                variant={failure === key ? 'primary' : 'secondary'}
                                onClick={() => toggleFailure(key)}>
                                {labels[key]}
                            </Button>
                        ))}
                    </div>
                </details>
                <small>{labels.note}</small>
            </div>
            {models ? (
                <div className={styles.models}>
                    <h2>{labels.models}</h2>
                    {providers
                        .filter(p => available.has(p.id))
                        .map(provider => (
                            <div key={provider.id}>
                                <strong>{provider.name}</strong>
                                <ProviderCardProxyEntry t={t} provider={{ provider: provider.id }} configured keyConfigured />
                            </div>
                        ))}
                    <ModelsFooterProxyEntry t={t} active={locale} files={files} />
                </div>
            ) : (
                <PluginPage title="Proxy Provider" locale={locale}>
                    <ProxySettingsPage view="page" t={t} active={locale} files={files} />
                </PluginPage>
            )}
        </div>
    );
}
