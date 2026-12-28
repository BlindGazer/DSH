import { useEffectiveTheme } from '@kalex/dsh-core';
import { type MouseEvent, useMemo, useState } from 'react';
import type { ModelDirectories } from '../../src/client/features/settings/modelSelectionSource.ts';
import { OpenAICodexController, useCodexState } from '../../src/client/features/settings/openAICodexRuntime.ts';
import { PendingResets } from '../../src/client/features/settings/pendingResets.ts';
import { accountName } from '../../src/shared/accountIdentity.ts';
import { type OpenAICodexText, translateOpenAICodex } from '../../src/shared/constants/localizations/OpenAICodexLocalization.ts';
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
    const [demo, setDemo] = useState(() => createDemo(true, 'accounts'));
    const { controller, scene, twoLimits } = demo;
    const { snapshot } = useCodexState(controller);
    const account = snapshot?.accounts.find(item => item.loggedIn && item.models.some(model => model.enabled));
    const model = account?.models.find(item => item.enabled);
    const route = account && model ? `${account.accountLabel}/${model.id}` : '';
    // Сохраняем ссылку на каталог между опросами, как в DSH.
    const directories = useMemo<ModelDirectories>(() => {
        const selection = { current: { provider: 'openai-hub', model: route }, routable: true };
        const source = { store: { getSnapshot: () => selection, subscribe: () => () => undefined }, load: async () => selection };
        return { directoryFor: () => source };
    }, [route]);
    const reset = (next: boolean, nextScene: DemoScene) => {
        setResults([]);
        setChat(false);
        setDemo(createDemo(next, nextScene));
    };
    const labels = demoText[locale];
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
    return {
        controller,
        locale,
        theme,
        width,
        results,
        measure: () => setResults(measurePanel()),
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
        modelName: account && model ? `${accountName(account)} / ${model.name}` : labels.noModel,
        toggleChat: () => setChat(!chat),
        toggleLocale: () => {
            setResults([]);
            setLocale(locale === 'ru' ? 'en' : 'ru');
        },
        toggleTheme: () => document.documentElement.setAttribute('data-theme', theme === 'light' ? 'dark' : 'light'),
        twoLimits,
        toggleLimits: () => reset(!twoLimits, scene),
        reset: () => reset(twoLimits, scene)
    };
}
