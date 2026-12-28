import type { DshLocaleCode, DshLocaleSnapshot, DshLocalizedSlotProps, DshSlotRegistrationOptions, DshThemeProps } from '@kalex/dsh-core';
import type { FunctionComponent } from 'react';
import type { DirectoryPickerProps } from '../../src/client/features/manage-workspaces/components/DirectoryPicker.tsx';
import { createSnapshotStore } from '../../src/client/features/manage-workspaces/services/snapshotStore.ts';
import { apply } from '../../src/client/index.tsx';
import type { WorkspaceManagerClientContext, WorkspaceView } from '../../src/client/models/WorkspaceManagerClientContext.ts';
import { createDemoApi } from './demoApi.ts';

type Contribution = Parameters<WorkspaceManagerClientContext['contextMenus']['register']>[0];
export type DemoSlotProps = DshThemeProps & DshLocalizedSlotProps & Pick<DirectoryPickerProps, 'renderFactorySlot'>;
type Slot = DshSlotRegistrationOptions & { readonly Component: FunctionComponent<DemoSlotProps> };

export function startDemo() {
    const api = createDemoApi();
    const previous = globalThis.fetch;
    const intercept: typeof fetch = (input, init) =>
        input instanceof URL && input.pathname.includes('/api/dsh-workspace-') ? api.request(input, init) : previous(input, init);
    globalThis.fetch = intercept;
    const disposers: Array<() => void> = [];
    const effect: WorkspaceManagerClientContext['effect'] = setup => {
        const dispose = setup() ?? (() => undefined);
        disposers.push(dispose);
        return dispose;
    };
    const menus = new Set<Contribution>();
    const slots = new Set<Slot>();
    const language = createSnapshotStore<DshLocaleSnapshot>({ active: 'ru', revision: 0 });
    const dictionaries = new Map<string, Readonly<Record<string, string>>>();
    const t = (key: string) => dictionaries.get(language.getSnapshot().active)?.[key] ?? key;
    const item: WorkspaceView = {
        workspaceId: 'demo',
        title: 'Plugins',
        path: api.target('').path,
        sessionIds: [],
        createdAt: '',
        updatedAt: ''
    };
    const list = createSnapshotStore({ items: [item] });

    apply({
        effect,
        slots: {
            inject: (_name, setup) => effect(setup),
            register: (options, component) => {
                const slot = { ...options, Component: component as FunctionComponent<DemoSlotProps> };
                slots.add(slot);
                return () => slots.delete(slot);
            }
        },
        locale: {
            ...language,
            getLocale: language.getSnapshot,
            bind: () => t,
            register: (_namespace, locale, copy) => {
                dictionaries.set(locale, copy);
                return () => dictionaries.delete(locale);
            }
        },
        contextMenus: {
            register: contribution => {
                menus.add(contribution);
                return () => menus.delete(contribution);
            }
        },
        remoteAccess: {
            source: (_resource, _id, action) => (action === 'session/create' ? api.canCreate : api.canEdit),
            whenAccess: (_action, setup) => setup()
        },
        workspaces: { list, create: async ({ path }) => ({ ...item, workspaceId: 'checkout', path }) },
        sessions: { create: async () => 'session' },
        uiWorkspace: { openSession: api.openSession }
    });

    return {
        api,
        menus: [...menus].toSorted((a, b) => a.order - b.order),
        slots: [...slots].filter(slot => slot.name !== 'contextMenu.icon' && !slot.id?.endsWith('.notifications')),
        syncWorkspace(title: string) {
            const target = api.target(title);
            list.set({ items: [{ ...item, title: target.displayTitle, path: target.path }] });
            return target;
        },
        setLocale(active: DshLocaleCode) {
            const snapshot = language.getSnapshot();
            if (active !== snapshot.active) language.set({ active, revision: snapshot.revision + 1 });
        },
        dispose() {
            for (const release of disposers.splice(0).toReversed()) release();
            if (globalThis.fetch === intercept) globalThis.fetch = previous;
        }
    };
}

export type DemoRuntime = ReturnType<typeof startDemo>;
