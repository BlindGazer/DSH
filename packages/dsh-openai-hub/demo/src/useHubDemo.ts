import { useEffectiveTheme } from '@kalex/dsh-core';
import { type KeyboardEvent, type MouseEvent, useMemo, useState } from 'react';
import type { ModelDirectories } from '../../src/client/features/settings/modelSelectionSource.ts';
import { notifyHub } from '../../src/client/features/settings/notifyHub.ts';
import { OpenAICodexController, useCodexState } from '../../src/client/features/settings/openAICodexRuntime.ts';
import { PendingResets } from '../../src/client/features/settings/pendingResets.ts';
import { accountName } from '../../src/shared/accountIdentity.ts';
import { type OpenAICodexText, translateOpenAICodex } from '../../src/shared/constants/localizations/OpenAICodexLocalization.ts';
import { ProviderRoute } from '../../src/shared/constants/runtime.ts';
import { callback, type DemoScene, demoRemote } from './demoRemote.ts';
import { measurePanel } from './measurePanel.ts';
import { demoText } from './shared/constants/localizations/demo.ts';

function createDemo(twoLimits: boolean, scene: DemoScene) {
    const { remote, approveDevice } = demoRemote(twoLimits, scene);
    const controller = new OpenAICodexController(remote, new PendingResets(false), url =>
        url === callback ? { url } : { issue: 'invalid_url' }
    );
    return { controller, approveDevice, scene, twoLimits };
}

export function useHubDemo() {
    const theme = useEffectiveTheme();
    const [results, setResults] = useState<string[]>([]);
    const [locale, setLocale] = useState<'ru' | 'en'>('ru');
    const [width, setWidth] = useState(540);
    const [chat, setChat] = useState(false);
    const [draft, setDraft] = useState('');
    const [selected, setSelected] = useState('');
    const [demo, setDemo] = useState(() => createDemo(true, 'accounts'));
    const { controller, scene, twoLimits } = demo;
    const { snapshot } = useCodexState(controller);
    const labels = demoText[locale];
    const account = snapshot?.accounts.find(item => item.loggedIn);
    const loading = scene === 'loading' && account?.catalogStatus === 'fallback';
    const models = (chat ? (snapshot?.accounts ?? []) : []).flatMap(item => {
        if (!item.loggedIn) return [];
        const name = accountName(item);
        return item.models
            .filter(model => model.enabled)
            .map(model => ({
                value: `${item.accountLabel}/${model.id}`,
                label: `${name} / ${model.name}`
            }));
    });
    const options = [...models, { value: 'other', label: labels.other }, { value: 'stale', label: labels.stale }];
    const route = selected ? (options.find(option => option.value === selected)?.value ?? 'stale') : (models[0]?.value ?? '');
    // Сохраняем ссылку на каталог между опросами, как в DSH.
    const directories = useMemo<ModelDirectories>(() => {
        const selection = { current: { provider: route === 'other' ? 'other' : ProviderRoute, model: route }, routable: route !== 'stale' };
        const source = { store: { getSnapshot: () => selection, subscribe: () => () => undefined }, load: async () => selection };
        return { directoryFor: () => source };
    }, [route]);
    const reset = (next: boolean, nextScene: DemoScene) => {
        setResults([]);
        setDraft('');
        setChat(false);
        setSelected('');
        setDemo(createDemo(next, nextScene));
    };
    const browser = snapshot?.callbackUrlRequested;
    const text = (key: OpenAICodexText, params?: Readonly<Record<string, string | number>>) => {
        if (key === 'manualCallbackHint') return labels.browser.replace('{url}', callback);
        if (key === 'callbackFailed') return labels.invalidUrl.replace('{url}', callback);
        if (key === 'callbackPlaceholder') return callback;
        if (key === 'openVerification') return browser ? callback : labels.verify;
        if (key === 'scanVerification') return browser ? labels.scanBrowser : labels.scan;
        return translateOpenAICodex(locale, key, params);
    };
    const verify = (event: MouseEvent<HTMLElement>) => {
        const link = event.target instanceof Element ? event.target.closest('a') : null;
        if (!link || link.href !== snapshot?.verificationUri) return;
        event.preventDefault();
        if (!browser) void demo.approveDevice().then(() => controller.load(true));
    };
    const toggleLocale = () => {
        setResults([]);
        setLocale(locale === 'ru' ? 'en' : 'ru');
    };
    return {
        controller,
        draft,
        setDraft,
        locale,
        theme,
        width,
        results,
        measure: () => setResults(measurePanel(text('quotaNoData'))),
        setWidth: (next: number) => {
            setResults([]);
            setWidth(next);
        },
        text,
        labels,
        verify,
        scene,
        setScene: (next: DemoScene) => reset(twoLimits, next),
        chat,
        directories,
        options,
        route,
        setSelected,
        showNotification: () => notifyHub('error', 'catalogError', 'catalogResponseFailed', account && accountName(account)),
        showCatalogAction: account && (scene === 'catalog' || loading),
        catalogStatus: scene === 'catalog' && account?.catalogStatus === 'error' ? labels.catalogUnavailable : '',
        refreshInBackground: () => account && controller.refreshCatalog(account.accountLabel, 'background'),
        toggleChat: () => setChat(!chat),
        toggleLocale,
        // Эмулируем смену языка оболочки, не переводя фокус из открытого диалога на панель демо.
        handleShortcut: (event: KeyboardEvent) => {
            if (event.altKey && !event.ctrlKey && !event.repeat && event.code === 'KeyL') {
                event.preventDefault();
                toggleLocale();
            }
        },
        toggleTheme: () => document.documentElement.setAttribute('data-theme', theme === 'light' ? 'dark' : 'light'),
        twoLimits,
        toggleLimits: () => reset(!twoLimits, scene),
        reset: () => reset(twoLimits, scene)
    };
}
