import { Button, type DshLocaleCode, type DshThemeMode, type DshThemeProps, type DshTranslate, ThemedSelect } from '@kalex/dsh-core';
import { PluginPage } from '../../../dsh-core/demo/shared/PluginPage.tsx';
import { useProxyStore } from '../../src/client/app/proxyStore.ts';
import { openModelSettings } from '../../src/client/features/settings-modal/hooks/useSettingsActions.ts';
import { proxyDictionaries } from '../../src/shared/constants/localizations/ProxyLocalization.ts';
import { type createDemoBackend, failures, scenarios } from '../../test/fixtures/demoBackend.ts';
import { available, providers } from '../../test/fixtures/providers.ts';
import { demoLabels } from './constants/localizations/demo.ts';
import { DemoFilePicker } from './DemoFilePicker.tsx';
import { cardFor, DemoForm, Footer, SettingsPage } from './demoSlots.ts';
import styles from './ProxyDemo.module.scss';
import { useDemoScenario } from './useDemoScenario.ts';

interface ProxyDemoProps {
    readonly locale: DshLocaleCode;
    readonly theme: DshThemeMode;
    readonly backend: ReturnType<typeof createDemoBackend>;
}

export function ProxyDemo({ locale, theme, backend }: ProxyDemoProps) {
    const snap = useProxyStore();
    const { scenario, select, models, showPage, showCards, form, choose, downloads, failure, toggleFailure } = useDemoScenario(
        backend,
        snap.modalOpen,
        locale
    );
    const labels = demoLabels[locale];
    const useTheme: DshThemeProps['useTheme'] = selector => selector({ active: { colorScheme: theme } });
    const dictionary: Readonly<Record<string, string>> = proxyDictionaries[locale];
    const t: DshTranslate = (key, params) =>
        (dictionary[key] ?? key).replace(/\{(\w+)\}/g, (part, k: string) => String(params?.[k] ?? part));
    return (
        <div className={styles.demo} data-scheme={theme}>
            <div className={styles.tools}>
                <Button onClick={models ? showPage : () => openModelSettings()}>{models ? labels.page : labels.models}</Button>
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
                        <Button size="small" onClick={backend.removeEditedProfile}>
                            {labels.removeEdited}
                        </Button>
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
                <small>
                    {labels.note} {labels.downloads} {new Intl.NumberFormat(locale).format(downloads)}
                </small>
            </div>
            <DemoForm.Provider value={form}>
                {models ? (
                    <div className={styles.models}>
                        <h2>{labels.models}</h2>
                        {providers
                            .filter(p => available.has(p.id))
                            .map(provider => {
                                const Card = cardFor(provider.id);
                                return (
                                    <div key={provider.id}>
                                        <strong>{provider.name}</strong>
                                        <Card t={t} useTheme={useTheme} provider={{ provider: provider.id }} configured keyConfigured />
                                    </div>
                                );
                            })}
                        <Footer t={t} useTheme={useTheme} />
                    </div>
                ) : (
                    <div className={styles.panel}>
                        <PluginPage title="Proxy Provider" locale={locale}>
                            <SettingsPage view="page" t={t} useTheme={useTheme} />
                        </PluginPage>
                    </div>
                )}
            </DemoForm.Provider>
            {choose && <DemoFilePicker locale={locale} t={t} choose={choose} />}
        </div>
    );
}
