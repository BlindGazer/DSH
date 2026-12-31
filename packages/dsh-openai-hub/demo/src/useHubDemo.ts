import { useEffectiveTheme } from '@kalex/dsh-core';
import { type KeyboardEvent, type MouseEvent, useMemo, useState, useSyncExternalStore } from 'react';
import type { ModelDirectories } from '../../src/client/features/settings/modelSelectionSource.ts';
import { notifyHub } from '../../src/client/features/settings/notifyHub.ts';
import { OpenAICodexController, useCodexState } from '../../src/client/features/settings/openAICodexRuntime.ts';
import { PendingResets } from '../../src/client/features/settings/pendingResets.ts';
import { accountName } from '../../src/shared/accountIdentity.ts';
import {
    type OpenAICodexText,
    openAICodexLocaleDictionaries,
    translateOpenAICodex
} from '../../src/shared/constants/localizations/OpenAICodexLocalization.ts';
import { ProviderRoute } from '../../src/shared/constants/runtime.ts';
import { demoLanguage, demoPanels } from './demoPanels.ts';
import { callback, type DemoScene, demoRemote } from './demoRemote.ts';
import { measurePanel } from './measurePanel.ts';
import { demoText } from './shared/constants/localizations/demo.ts';

function createDemo(twoLimits: boolean, scene: DemoScene, language: ReturnType<typeof demoLanguage>, onCatalogRequest: () => void) {
    const api = demoRemote(twoLimits, scene, onCatalogRequest);
    const controller = new OpenAICodexController(api.remote, new PendingResets(false), url =>
        url === callback ? { url } : { issue: 'invalid_url' }
    );
    const panel = demoPanels(controller, api.remote, language);
    return { controller, api, scene, twoLimits, panel };
}

export function useHubDemo() {
    const theme = useEffectiveTheme();
    const [results, setResults] = useState<string[]>([]);
    const [language] = useState(demoLanguage);
    const { active: locale } = useSyncExternalStore(language.subscribe, language.getSnapshot);
    const [width, setWidth] = useState(540);
    const [chat, setChat] = useState(false);
    const [page, setPage] = useState(false);
    const [draft, setDraft] = useState('');
    const [selected, setSelected] = useState('');
    const [requests, setRequests] = useState(0);
    const countRequest = () => setRequests(count => count + 1);
    const [demo, setDemo] = useState(() => createDemo(true, 'accounts', language, countRequest));
    const { controller, scene, twoLimits, api } = demo;
    const [background, setBackground] = useState<Promise<void>>();
    const delayed = scene === 'delayed' || scene === 'delayedFailure';
    const { snapshot } = useCodexState(controller);
    const labels = demoText[locale];
    const account =
        snapshot?.accounts.findLast(item => item.loggedIn && item.catalogStatus === 'error') ??
        snapshot?.accounts.find(item => item.loggedIn);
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
        api.finish();
        setBackground(undefined);
        setRequests(0);
        setDemo(createDemo(next, nextScene, language, countRequest));
    };
    const browser = snapshot?.callbackUrlRequested;
    const text = (key: string, params?: Readonly<Record<string, string | number>>) => {
        if (key === 'manualCallbackHint') return labels.browser.replace('{url}', callback);
        if (key === 'callbackFailed') return labels.invalidUrl.replace('{url}', callback);
        if (key === 'callbackPlaceholder') return callback;
        if (key === 'openVerification') return browser ? callback : labels.verify;
        if (key === 'scanVerification') return browser ? labels.scanBrowser : labels.scan;
        return Object.hasOwn(openAICodexLocaleDictionaries[locale], key)
            ? translateOpenAICodex(locale, key as OpenAICodexText, params)
            : key;
    };
    const verify = (event: MouseEvent<HTMLElement>) => {
        const link = event.target instanceof Element ? event.target.closest('a') : null;
        if (!link || link.href !== snapshot?.verificationUri) return;
        event.preventDefault();
        if (!browser) void api.approveDevice().then(() => controller.load(true));
    };
    const toggleLocale = () => {
        setResults([]);
        language.toggle();
    };
    const refreshInBackground = () => {
        if (!account || background) return;
        const request = controller.refreshCatalog(account.accountLabel).then(
            () => undefined,
            () => undefined
        );
        setBackground(request);
        void request.then(() => setBackground(current => (current === request ? undefined : current)));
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
        page,
        panel: demo.panel(page),
        togglePage: () => {
            setResults([]);
            setPage(!page);
        },
        directories,
        options,
        route,
        setSelected,
        showNotification: () => notifyHub('error', 'catalogResponseFailed', account ? accountName(account) : 'Home'),
        showCatalogAction: account && (scene === 'catalog' || loading || delayed),
        catalogStatus:
            (scene === 'catalog' || scene === 'loginCatalog') && account?.catalogStatus === 'error' ? labels.catalogUnavailable : '',
        refreshInBackground,
        pending: Boolean(background),
        delayed,
        requests,
        finish: api.finish,
        recover: () => {
            api.recover();
            refreshInBackground();
        },
        toggleChat: () => setChat(!chat),
        toggleLocale,
        // Эмулируем смену языка оболочки, не переводя фокус из открытого диалога на панель демо.
        handleShortcut: (event: KeyboardEvent) => {
            if (event.altKey && !event.ctrlKey && !event.repeat && event.code === 'KeyL') {
                event.preventDefault();
                toggleLocale();
            }
            if (delayed && event.altKey && !event.ctrlKey && !event.repeat && event.code === 'KeyR') {
                event.preventDefault();
                api.finish();
            }
        },
        toggleTheme: () => document.documentElement.setAttribute('data-theme', theme === 'light' ? 'dark' : 'light'),
        twoLimits,
        toggleLimits: () => reset(!twoLimits, scene),
        reset: () => reset(twoLimits, scene)
    };
}
