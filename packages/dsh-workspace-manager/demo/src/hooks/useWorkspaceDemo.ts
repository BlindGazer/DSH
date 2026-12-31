import { type DshLocaleCode, publishNotification } from '@kalex/dsh-core';
import {
    type KeyboardEvent as ReactKeyboardEvent,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
    useSyncExternalStore
} from 'react';
import { createSnapshotStore } from '../../../src/client/features/manage-workspaces/services/snapshotStore.ts';
import { demoLabels, type NativeCommand, type Scenario, type Tab } from '../constants/localizations/demo.ts';
import type { DemoRuntime } from '../runtime.ts';

function preview(action: NativeCommand) {
    publishNotification({
        source: 'DSH',
        severity: 'info',
        title: lang => demoLabels[lang][action],
        message: lang => demoLabels[lang].preview
    });
}

export function useWorkspaceDemo(runtime: DemoRuntime, locale: DshLocaleCode) {
    const [scenario, setScenario] = useState<Scenario>('normal');
    const [tab, setTab] = useState<Tab>('menu');
    const [loadKey, setLoadKey] = useState(0);
    const [vscodeRevision, reconnectVscode] = useState(0);
    const { vscodeRequests } = runtime.api;
    const counts = useSyncExternalStore(vscodeRequests.subscribe, vscodeRequests.getSnapshot);
    const showVscode = scenario.startsWith('vscode') || counts.lastExample === scenario;
    const [title, setTitle] = useState('Plugins');
    const [draft, setDraft] = useState(title);
    const [target, setTarget] = useState(() => runtime.api.target(title));
    const [command, setCommand] = useState<NativeCommand>();
    const [expanded, setExpanded] = useState(true);
    const trigger = useRef<HTMLButtonElement>(null);
    const list = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => runtime.setLocale(locale), [locale, runtime]);
    useEffect(() => {
        if (!showVscode) return;
        function reconnect(event: KeyboardEvent) {
            if (event.key !== 'F8' || !event.shiftKey || event.ctrlKey || event.altKey || event.metaKey || event.repeat) return;
            event.preventDefault();
            reconnectVscode(current => current + 1);
        }
        window.addEventListener('keydown', reconnect);
        return () => window.removeEventListener('keydown', reconnect);
    }, [showVscode]);
    const menuStore = useMemo(() => {
        const resolve = () => runtime.menus.flatMap(menu => menu.resolve(target).map(action => ({ ...action, order: menu.order })));
        const store = createSnapshotStore<ReturnType<typeof resolve>>([]);
        return {
            getSnapshot: store.getSnapshot,
            subscribe(listener: () => void) {
                if (!expanded || tab !== 'menu') return () => undefined;
                const sources = new Set(runtime.menus.flatMap(menu => menu.observe(target)));
                const release = [...sources].map(source => source.subscribe(() => store.set(resolve())));
                store.set(resolve());
                release.push(store.subscribe(listener));
                return () => {
                    for (const unsubscribe of release) unsubscribe();
                };
            }
        };
    }, [expanded, tab, target, runtime]);
    const actions = useSyncExternalStore(menuStore.subscribe, menuStore.getSnapshot);

    function choose(value: Scenario) {
        runtime.api.choose(value);
        setScenario(value);
        setTarget(runtime.syncWorkspace(title));
        setExpanded(true);
        if (value === 'pageLoad') setTab('page');
        else if (value === 'generalLoad') setTab('settings');
        else if (value === 'settingsFailure' || value === 'settingsField') setTab(tab === 'menu' ? 'settings' : tab);
        else if (value !== 'normal' && value !== 'loading') setTab('menu');
        // Повтор выбора примера должен запускать чтение и на уже открытой вкладке.
        if (value === 'pageLoad' || value === 'generalLoad' || value === 'loading') setLoadKey(current => current + 1);
    }

    function runNative(action: NativeCommand) {
        if (action === 'reveal' || action === 'session') return preview(action);
        setDraft(title);
        setCommand(action);
    }

    function confirm() {
        if (command === 'edit') {
            setTitle(draft.trim());
            setTarget(runtime.syncWorkspace(draft.trim()));
        } else if (command) preview(command);
        setCommand(undefined);
    }

    function toggle(open: boolean) {
        setExpanded(open);
        if (open) queueMicrotask(() => list.current?.querySelector('button')?.focus());
        else trigger.current?.focus();
    }

    function navigate(event: ReactKeyboardEvent<HTMLButtonElement>) {
        if (event.key === 'Escape') return toggle(false);
        const items = Array.from(list.current?.querySelectorAll('button') ?? []);
        const index = items.indexOf(event.currentTarget);
        const keys: Record<string, number> = { Home: 0, End: items.length - 1, ArrowDown: index + 1, ArrowUp: index - 1 };
        const next = keys[event.key];
        if (next === undefined) return;
        event.preventDefault();
        items[(next + items.length) % items.length]?.focus();
    }

    return {
        scenario,
        choose,
        loadKey,
        vscodeRevision,
        vscodeCounts: showVscode ? counts : undefined,
        tab,
        setTab,
        title: target.displayTitle,
        command,
        draft,
        setDraft,
        confirm,
        cancel: () => setCommand(undefined),
        runNative,
        expanded,
        trigger,
        list,
        toggle,
        navigate,
        actions
    };
}
