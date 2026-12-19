// @vitest-environment jsdom

// Интеграционная проверка формы и диагностики: HTTP заменен тестовыми ответами.

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';
import { RouterView } from '../src/client/app/RouterView.tsx';
import styles from '../src/client/app/routerStyles.module.scss';
import { DEFAULT_GLOBAL_SETTINGS, DEFAULT_PROJECT_SETTINGS } from '../src/shared/constants/constants.ts';
import { locales } from '../src/shared/constants/localizations/RouterUiLocalization.ts';
import type { ProjectSettings, RouterStateResponse } from '../src/shared/models/RouterModels.ts';

function state(settings: ProjectSettings): RouterStateResponse {
    return {
        sessionId: 'root-ui',
        workspaceRoot: '/workspace/project',
        resolverMode: settings.resolverMode,
        instructionsRoot: settings.instructionsRoot,
        resolvedInstructionsRoot: '/workspace/project/agents',
        rules: [],
        skills: [],
        areas: [],
        diagnostics: [],
        coverage: [],
        settings,
        globalSettings: DEFAULT_GLOBAL_SETTINGS,
        metrics: { estimatedTokens: 0, tokenBudget: 0, lastUpdated: 0 }
    };
}

async function withRouter(
    fetchRouter: (url: string, init?: RequestInit) => Promise<Response>,
    check: (container: HTMLElement) => Promise<void>,
    language: 'en' | 'ru' = 'en'
): Promise<void> {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('fetch', fetchRouter);
    const container = document.createElement('div');
    const root = createRoot(container);
    const dictionary: Readonly<Record<string, string>> = locales[language];
    document.body.append(container);
    try {
        await act(async () => root.render(<RouterView sessionId="root-ui" locale={language} t={key => dictionary[key] ?? key} />));
        await check(container);
    } finally {
        await act(async () => root.unmount());
        container.remove();
        vi.unstubAllGlobals();
    }
}

function button(container: HTMLElement, text: string): HTMLButtonElement {
    const match = Array.from(container.querySelectorAll('button')).find(node => node.textContent?.trim() === text);
    if (!match) throw new Error(`Button not found: ${text}`);
    return match;
}

async function click(container: HTMLElement, text: string): Promise<void> {
    await act(async () => button(container, text).click());
}

async function enter(input: HTMLInputElement, value: string): Promise<void> {
    await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });
}

test('selects Merge in absolute mode, cancels the draft, and saves the new mode and path together', async () => {
    const en = locales.en;
    const initial = { ...DEFAULT_PROJECT_SETTINGS, discoveryMode: 'fallback' } satisfies ProjectSettings;
    let snapshot = state(initial);
    const save = vi.fn((settings: ProjectSettings) => {
        snapshot = { ...state(settings), resolvedInstructionsRoot: null };
    });
    await withRouter(
        async (url, init) => {
            if (url.includes('/audit?')) return Response.json({ text: '' });
            if (url.endsWith('/settings') && typeof init?.body === 'string') {
                const request: { settings: ProjectSettings } = JSON.parse(init.body);
                save(request.settings);
                return Response.json({ ok: true, settings: request.settings });
            }
            return Response.json(snapshot);
        },
        async container => {
            await click(container, en.auditProject);
            const input = Array.from(container.querySelectorAll('label'))
                .find(label => label.textContent?.trim() === en.instructionsRoot)
                ?.querySelector('input');
            if (!input) throw new Error('Instructions root input not found');
            const cancel = button(container, en.cancelProject);
            expect(cancel.disabled).toBe(true);

            await click(container, en.resolverRelative);
            await click(container, en.resolverAbsolute);
            await click(container, en.discoveryMerge);
            expect(container.textContent).not.toContain(en.discoveryFallback);
            await click(container, en.discoveryStrict);
            await enter(input, '/shared/instructions');
            expect(cancel.disabled).toBe(false);
            await click(container, en.cancelProject);

            expect(button(container, en.resolverRelative)).toBeTruthy();
            expect(button(container, en.discoveryFallback)).toBeTruthy();
            expect(input.value).toBe(initial.instructionsRoot);
            expect(cancel.disabled).toBe(true);
            expect(save).not.toHaveBeenCalled();

            await click(container, en.resolverRelative);
            await click(container, en.resolverAbsolute);
            await enter(input, '/shared/instructions');
            await click(container, en.saveProject);

            expect(save).toHaveBeenCalledExactlyOnceWith({
                ...initial,
                resolverMode: 'absolute',
                discoveryMode: 'merge',
                instructionsRoot: '/shared/instructions'
            });
            expect(container.textContent).toContain(`${en.resolvedInstructionsRoot}: ${en.unknownProjectRoot}`);
            expect(cancel.disabled).toBe(true);
        }
    );
});

test('shows localized diagnostics for root and file failures and updates after discovery without saving', async () => {
    const ru = locales.ru;
    const initial = state({ ...DEFAULT_PROJECT_SETTINGS, resolverMode: 'absolute', instructionsRoot: '/shared/alias' });
    const rootError = 'instructions-root-unavailable';
    const missingFile = 'instruction-file-missing';
    let snapshot: RouterStateResponse = {
        ...initial,
        resolvedInstructionsRoot: null,
        diagnostics: [{ key: rootError, code: rootError, level: 'error', path: '/shared/alias', message: 'Root error' }]
    };
    const fetchRouter = vi.fn(async (url: string) => {
        if (url.includes('/audit?')) return Response.json({ text: '' });
        return Response.json(snapshot);
    });
    await withRouter(
        fetchRouter,
        async container => {
            await click(container, ru.auditProject);
            expect(container.textContent).toContain(`${ru.projectRoot}: /workspace/project`);
            expect(container.textContent).toContain(`${ru.configuredInstructionsRoot}: /shared/alias`);
            expect(container.textContent).toContain(`${ru.savedResolverMode}: ${ru.resolverAbsolute}`);
            expect(container.textContent).toContain(`${ru.resolvedInstructionsRoot}: ${ru.unknownProjectRoot}`);
            expect(container.textContent).toContain(ru.absoluteRootHint);
            expect(container.textContent).toContain(ru.rootMappingHint);

            await click(container, `${ru.diagnostics} (1)`);
            expect(container.querySelector(`.${styles.error}`)?.textContent).toContain(ru[rootError]);
            expect(container.textContent).not.toContain(missingFile);

            snapshot = {
                ...initial,
                resolvedInstructionsRoot: '/shared/canonical',
                diagnostics: [
                    { key: missingFile, code: missingFile, level: 'warning', path: '/shared/alias/AGENTS.md', message: 'File warning' }
                ]
            };
            await click(container, ru.refresh);
            expect(container.textContent).not.toContain(rootError);
            expect(container.querySelector(`.${styles.warning}`)?.textContent).toContain(ru[missingFile]);
            await click(container, ru.auditProject);
            expect(container.textContent).toContain(`${ru.resolvedInstructionsRoot}: /shared/canonical`);
            expect(fetchRouter.mock.calls.some(([url]) => url.endsWith('/settings'))).toBe(false);
        },
        'ru'
    );
});
