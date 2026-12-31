import { useEffectiveTheme } from '@kalex/dsh-core';
import { type KeyboardEvent, type MouseEvent, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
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
import { PackageId, ProviderRoute } from '../../src/shared/constants/runtime.ts';
import { demoLanguage, demoPanels } from './demoPanels.ts';
import { callback, type DemoScene, demoRemote } from './demoRemote.ts';
import { ocean } from './demoTheme.ts';
import { measurePanel } from './measurePanel.ts';
import { demoText } from './shared/constants/localizations/demo.ts';

type DemoView = 'settings' | 'other' | 'chat' | 'closed';
const emptyRequests = { snapshots: 0, writes: 0, quota: 0, catalog: 0 };

function createClient(
    api: ReturnType<typeof demoRemote>,
    language: ReturnType<typeof demoLanguage>,
    changeSubscriptions: (delta: number) => void,
    resets = new PendingResets(false)
) {
    const controller = new OpenAICodexController(api.remote, resets, url => (url === callback ? { url } : { issue: 'invalid_url' }));
    // Считаем и подписку оболочки демо, и подписки смонтированных компонентов, включая их снятие при смене клиента.
    const subscribe = controller.subscribe;
    controller.subscribe = listener => {
        const unsubscribe = subscribe(listener);
        changeSubscriptions(1);
        return () => {
            unsubscribe();
            changeSubscriptions(-1);
        };
    };
    const panel = demoPanels(controller, api.remote, language);
    return { controller, api, panel };
}

export function useHubDemo() {
    const [custom, setCustom] = useState(false);
    const theme = useEffectiveTheme(custom ? ocean.id : 'auto');
    const [results, setResults] = useState<string[]>([]);
    const [language] = useState(demoLanguage);
    const { active: locale } = useSyncExternalStore(language.subscribe, language.getSnapshot);
    const [width, setWidth] = useState(540);
    const [view, setView] = useState<DemoView>('settings');
    const [replacement, setReplacement] = useState('');
    const closedPanel = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        // При снятии панели вместе с диалогом исчезает и его исходная кнопка.
        if (view === 'closed') closedPanel.current?.querySelector<HTMLButtonElement>(replacement ? 'button:last-child' : 'button')?.focus();
    }, [view, replacement]);
    const chat = view === 'chat';
    const [page, setPage] = useState(false);
    const bundleKey = view === 'other' ? '@kalex/dsh-logger' : page ? PackageId : undefined;
    const [draft, setDraft] = useState('');
    const [selected, setSelected] = useState('');
    const [requests, setRequests] = useState(emptyRequests);
    const countRequest = (key: keyof typeof requests) => setRequests(current => ({ ...current, [key]: current[key] + 1 }));
    const [subscriptions, setSubscriptions] = useState(0);
    const changeSubscriptions = (delta: number) => setSubscriptions(current => current + delta);
    const [demo, setDemo] = useState(() => createClient(demoRemote(true, 'accounts', countRequest), language, changeSubscriptions));
    const { controller, api } = demo;
    const { scene, twoLimits, replies } = api;
    const held = useSyncExternalStore(replies.subscribe, replies.getSnapshot);
    const responses = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        // Кнопка открытия исчезает, а до ответа в панели ещё нет доступных действий.
        if (view !== 'settings' || !held.check) return;
        if (held.change === 'waiting' || held.check === 'waiting') responses.current?.querySelector('button')?.focus();
    }, [view, held.check, held.change]);
    const [background, setBackground] = useState<Promise<void>>();
    const delayed = scene === 'delayed' || scene === 'delayedFailure';
    const { snapshot } = useCodexState(controller);
    const labels = demoText[locale];
    const replaceable =
        view === 'closed' && !held.check && (scene === 'accounts' || scene === 'expired')
            ? snapshot?.accounts.map(item => ({
                  label: item.accountLabel,
                  text: replacement === item.accountLabel ? 'Replacement' : labels.replaceAccount.replace('{name}', accountName(item))
              }))
            : undefined;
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
    // Выбор сохранённого чата известен из каталога DSH и до первого ответа Hub.
    if (chat && !snapshot && scene === 'firstRead') models.push({ value: 'openai-home/gpt-6.3-astra', label: 'Home / Astra' });
    const options = [...models, { value: 'other', label: labels.other }, { value: 'stale', label: labels.stale }];
    const route = selected ? (options.find(option => option.value === selected)?.value ?? 'stale') : (models[0]?.value ?? '');
    // Сохраняем ссылку на каталог между опросами, как в DSH.
    const directories = useMemo<ModelDirectories>(() => {
        const selection = { current: { provider: route === 'other' ? 'other' : ProviderRoute, model: route }, routable: route !== 'stale' };
        const source = { store: { getSnapshot: () => selection, subscribe: () => () => undefined }, load: async () => selection };
        return { directoryFor: () => source };
    }, [route]);
    const navigate = (next: DemoView) => {
        setResults([]);
        setReplacement('');
        setView(next);
    };
    const close = () => navigate('closed');
    const reopenDelayed = () => {
        replies.arm('check');
        setPage(!page);
        navigate('settings');
    };
    const togglePage = () => {
        if (view === 'settings') setPage(!page);
        navigate('settings');
    };
    const restart = () => {
        navigate('settings');
        controller.dispose();
        setDemo(createClient(api, language, changeSubscriptions, controller.pendingResets));
    };
    const reset = (next: boolean, nextScene: DemoScene) => {
        navigate('settings');
        setDraft('');
        setSelected('');
        controller.dispose();
        replies.releaseAll();
        setBackground(undefined);
        setRequests(emptyRequests);
        setDemo(createClient(demoRemote(next, nextScene, countRequest), language, changeSubscriptions));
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
        view,
        panel: demo.panel(bundleKey),
        togglePage,
        showOther: () => navigate('other'),
        close,
        closedPanel,
        replacement,
        replace: (label: string) => {
            api.replace(label);
            setReplacement(label);
        },
        replaceable,
        reopenDelayed,
        responses,
        held,
        holdChange: () => replies.arm('change'),
        holdLogin: () => replies.arm('login'),
        holdWrites: () => (scene === 'uncertain' ? replies.arm('work', 'rename') : replies.arm('models')),
        finishReply: replies.finish,
        restart,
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
        subscriptions,
        finish: api.finish,
        recover: () => {
            api.recover();
            refreshInBackground();
        },
        toggleChat: () => {
            if (!chat && scene === 'firstRead' && !snapshot) replies.arm('check');
            navigate(chat ? 'settings' : 'chat');
        },
        toggleLocale,
        // Меняем вход и язык оболочки без перевода фокуса из диалога на панель демо.
        handleShortcut: (event: KeyboardEvent) => {
            if (!event.altKey || event.ctrlKey || event.repeat) return;
            const actions: Record<string, (() => void) | undefined> = {
                KeyL: toggleLocale,
                KeyP: view === 'settings' ? togglePage : undefined,
                KeyK: view === 'settings' ? close : undefined,
                KeyD: held.change === 'waiting' ? () => replies.finish('change') : undefined,
                KeyR: delayed ? api.finish : undefined,
                KeyW: held.work === 'waiting' ? () => replies.finish('work') : undefined,
                KeyH: held.rename === 'waiting' ? () => replies.finish('rename') : undefined
            };
            const action = actions[event.code];
            if (!action) return;
            event.preventDefault();
            action();
        },
        custom,
        toggleCustom: () => setCustom(!custom),
        toggleTheme: () => {
            setCustom(false);
            document.documentElement.setAttribute('data-theme', theme === 'light' ? 'dark' : 'light');
        },
        twoLimits,
        toggleLimits: () => reset(!twoLimits, scene),
        reset: () => reset(twoLimits, scene)
    };
}
