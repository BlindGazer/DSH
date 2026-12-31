// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { DEFAULT_GLOBAL_SETTINGS, DEFAULT_PROJECT_SETTINGS } from '../src/shared/constants/constants.ts';
import { locales } from '../src/shared/constants/localizations/RouterUiLocalization.ts';
import { demoLabels } from './src/translate.ts';

const transport = '../src/client/utils/api.ts';
const visibility = '../src/client/features/router/hooks/useRouterVisibility.ts';
const labels = locales.ru;
const host = document.createElement('div');
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
    vi.resetModules();
    vi.doMock(transport, () => import('./src/data/api.ts'));
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockRejectedValue(new Error('Unexpected request')));
    vi.stubGlobal('open', vi.fn());
    document.body.append(host);
    root = createRoot(host);
});

afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    history.replaceState(null, '', '/');
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.doUnmock(transport);
    vi.doUnmock(visibility);
    vi.useRealTimers();
    vi.resetModules();
});

async function openProject(query = 'example=logging', locale: 'ru' | 'en' = 'ru') {
    history.replaceState(null, '', `/?mode=router&${query}`);
    const core = await import('@kalex/dsh-core');
    const publish = vi.spyOn(core, 'publishNotification');
    const { routerApi } = await import('../src/client/features/router/services/routerApi.ts');
    const post = vi.spyOn(routerApi, 'post');
    const load = vi.spyOn(routerApi, 'loadState');
    const audit = vi.spyOn(routerApi, 'loadAudit');
    const { RouterDemo } = await import('./src/RouterDemo.tsx');
    const render = (language = locale) =>
        act(async () =>
            root.render(
                <>
                    <RouterDemo locale={language} />
                    <core.NotificationHost locale={language} />
                </>
            )
        );
    await render();
    const panel = host.querySelector('main');
    if (!panel) throw new Error('Missing Router panel');
    function expectLocalOnly() {
        expect(publish).not.toHaveBeenCalled();
        expect(host.querySelector('aside[data-queued="true"]')).toBeNull();
        expect(fetch).not.toHaveBeenCalled();
        expect(window.open).not.toHaveBeenCalled();
    }
    return { panel, post, load, audit, render, expectLocalOnly, modal: `[data-testid="${core.TestId.Common.ModalCard}"]` };
}

function button(text: string) {
    const match = [...host.querySelectorAll('main button')].find(node => node.textContent?.trim() === text);
    if (!(match instanceof HTMLButtonElement)) throw new Error(`Missing button: ${text}`);
    return match;
}

function click(text: string) {
    return act(async () => button(text).click());
}

function advance(ms: number) {
    return act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
    });
}

function expectLocalMessage(panel: HTMLElement, message: string) {
    expect([...panel.querySelectorAll('p')].filter(node => node.textContent === message)).toHaveLength(1);
}

function logging() {
    const flag = host.querySelector<HTMLInputElement>('main form input[type=checkbox]');
    if (!flag) throw new Error('Missing logging switch');
    return flag;
}

async function enterPath(path: string, selector = 'main form input') {
    const input = host.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector);
    const prototype = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setValue = Object.getOwnPropertyDescriptor(prototype, 'value')?.set;
    if (!input || !setValue) throw new Error('Missing path input');
    await act(async () => {
        setValue.call(input, path);
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    return input;
}

describe('Router project events (integration with the demo transport)', () => {
    test('a failed state request stays in the Router panel', async () => {
        const { panel, load, post, expectLocalOnly } = await openProject('example=error');
        expectLocalMessage(panel, `${labels.routerLoadFailed}: HTTP 503`);
        expect(load).toHaveBeenCalledOnce();
        expect(post).not.toHaveBeenCalled();
        expectLocalOnly();
    });

    test('a missing logging flag cannot reach the retry after an unconfirmed project save', async () => {
        const { panel, post, expectLocalOnly } = await openProject('example=logging&project=incomplete&state=logging');
        await click(labels.auditProject);
        await enterPath('local');
        await click(labels.saveProject);
        await click(labels.refresh);
        expectLocalMessage(panel, labels.saveProjectFailed);
        await click(labels.saveProject);
        expect(post.mock.calls.at(-1)?.[2]).toMatchObject({ settings: { instructionsRoot: 'local', projectLogging: true } });
        expect(logging().checked).toBe(true);
        expectLocalMessage(panel, labels.saved);
        expectLocalOnly();
    });

    test.each(['lost-ack', 'partial-ack'])('a partial state after %s retains the previous snapshot until a valid poll', async scenario => {
        vi.doMock(visibility, () => ({ useRouterVisibility: () => true }));
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const { panel, post, expectLocalOnly } = await openProject(`example=logging&state=categories&project=${scenario}`);
        await click(labels.auditProject);
        const enabled = logging().checked;
        await enterPath('first');
        await act(async () => logging().click());
        await click(labels.saveProject);
        await enterPath('agents');
        await act(async () => logging().click());
        await act(async () => {
            await vi.advanceTimersByTimeAsync(5000);
        });
        await click(labels.memory);
        expectLocalMessage(panel, labels.invalidRouterState);
        await act(async () => {
            await vi.advanceTimersByTimeAsync(10000);
        });
        await click(labels.auditProject);
        expect(panel.textContent).not.toContain(labels.invalidRouterState);
        expectLocalMessage(panel, labels.saveProjectFailed);
        await click(labels.saveProject);
        expect(post.mock.calls.at(-1)?.[2]).toMatchObject({
            settings: { instructionsRoot: 'agents', projectLogging: enabled, tokenBudget: 21000 }
        });
        expectLocalOnly();
    });

    test('a partial first response allows a local retry without a write', async () => {
        const { panel, post, load, expectLocalOnly } = await openProject('state=initial');
        expectLocalMessage(panel, labels.invalidRouterState);
        await click(labels.retry);
        await click(labels.auditProject);
        expect(logging().checked).toBe(true);
        expect(load).toHaveBeenCalledTimes(2);
        expect(post).not.toHaveBeenCalled();
        expectLocalOnly();
    });

    test.each([true, false])('a pending retry is visible, unique and restores focus (success: %s)', async success => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const { panel, load, post, expectLocalOnly } = await openProject('state=initial&retry=slow');
        const { TestId } = await import('@kalex/dsh-core');
        const retry = button(labels.retry);
        retry.focus();
        if (!success)
            load.mockImplementationOnce(async () => {
                await new Promise<void>(resolve => setTimeout(resolve, 2000));
                throw new Error('private-response');
            });
        await click(labels.retry);
        expect(panel.textContent).toContain(labels.loading);
        expect(retry.dataset.testid).toBe(TestId.Common.Button);
        expect(panel.querySelector('button:enabled')).toBeNull();
        await act(async () => {
            retry.click();
            await vi.advanceTimersByTimeAsync(2000);
        });
        expect(document.activeElement).toBe(button(success ? labels.refresh : labels.retry));
        if (!success) expectLocalMessage(panel, labels.routerRequestFailed);
        expect(load).toHaveBeenCalledTimes(2);
        expect(post).not.toHaveBeenCalled();
        expectLocalOnly();
    });

    test.each(['retry', 'outside', 'none'])('automatic recovery preserves focus ownership (%s)', async focus => {
        vi.doMock(visibility, () => ({ useRouterVisibility: () => true }));
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const { expectLocalOnly } = await openProject('state=initial&poll=on');
        const outside = document.createElement('button');
        host.append(outside);
        try {
            if (focus === 'retry') button(labels.retry).focus();
            if (focus === 'outside') outside.focus();
            await advance(10000);
            const expected = focus === 'retry' ? button(labels.refresh) : focus === 'outside' ? outside : document.body;
            expect(document.activeElement === expected).toBe(true);
            expectLocalOnly();
        } finally {
            outside.remove();
        }
    });

    test('an automatic retry replaces the initial error with progress and does not duplicate the request', async () => {
        vi.doMock(visibility, () => ({ useRouterVisibility: () => true }));
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const { panel, load, post, expectLocalOnly } = await openProject('state=initial&retry=slow');
        expectLocalMessage(panel, labels.invalidRouterState);
        button(labels.retry).focus();
        await act(async () => {
            await vi.advanceTimersByTimeAsync(10000);
        });
        expect(button(labels.loading).disabled).toBe(true);
        await act(async () => {
            await vi.advanceTimersByTimeAsync(2000);
        });
        expect(button(labels.refresh).disabled).toBe(false);
        expect(document.activeElement === button(labels.refresh)).toBe(true);
        expect(load).toHaveBeenCalledTimes(2);
        expect(post).not.toHaveBeenCalled();
        expectLocalOnly();
    });

    test.each(['', '&retry=slow'])('reactivation%s focuses Refresh only after it is enabled', async delay => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const { post, expectLocalOnly } = await openProject(`state=inactive${delay}`);
        const focused: string[] = [];
        button(labels.reloadRouter).focus();
        const record = () => focused.push(document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent ?? '');
        document.addEventListener('focusin', record);
        try {
            await click(labels.reloadRouter);
            if (delay) await advance(2000);
            expect(focused).not.toContain(labels.pluginSettings);
            expect(document.activeElement === button(labels.refresh)).toBe(true);
            expect(post).toHaveBeenCalledOnce();
            expectLocalOnly();
        } finally {
            document.removeEventListener('focusin', record);
        }
    });

    test('initial visibility owns the first request and a failed manual retry resets the backoff', async () => {
        const visible = vi.fn<() => boolean | undefined>();
        vi.doMock(visibility, () => ({ useRouterVisibility: visible }));
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const { panel, render, load, expectLocalOnly } = await openProject('state=initial&poll=on');
        expect(load).not.toHaveBeenCalled();
        visible.mockReturnValue(true);
        await render();
        expectLocalMessage(panel, labels.invalidRouterState);
        expect(load).toHaveBeenCalledOnce();
        await advance(1000);
        load.mockRejectedValueOnce(new Error('private-response'));
        await click(labels.retry);
        await advance(9999);
        expectLocalMessage(panel, labels.routerRequestFailed);
        expect(load).toHaveBeenCalledTimes(2);
        await advance(1);
        expect(load).toHaveBeenCalledTimes(3);
        expect(button(labels.refresh).disabled).toBe(false);
        expectLocalOnly();
    });

    test.each([500, 9000])('a manual retry after %i ms restarts the normal interval from the response', async elapsed => {
        vi.doMock(visibility, () => ({ useRouterVisibility: () => true }));
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const { panel, load, expectLocalOnly } = await openProject('state=initial&retry=slow&poll=on');
        await advance(elapsed);
        await click(labels.retry);
        await advance(2000);
        expect(panel.textContent).toContain(`${labels.autoSync}: 3 ${labels.seconds}`);
        await advance(2999);
        expect(load).toHaveBeenCalledTimes(2);
        await advance(1);
        expect(load).toHaveBeenCalledTimes(3);
        await advance(9000);
        expect(load).toHaveBeenCalledTimes(6);
        expectLocalOnly();
    });

    test.each([2000, 3000, 5000, 10000] as const)(
        'a retry that discovers a %i ms interval is itself the first chart point',
        async pollingIntervalMs => {
            vi.doMock(visibility, () => ({ useRouterVisibility: () => true }));
            vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
            const { panel, load, expectLocalOnly } = await openProject('state=initial&retry=slow&poll=on');
            const { globalSettingsApi, notifyGlobalSettingsSaved } = await import(
                '../src/client/features/global-settings/globalSettingsApi.ts'
            );
            const saved = await globalSettingsApi.save({ ...DEFAULT_GLOBAL_SETTINGS, pollingIntervalMs }, new AbortController().signal);
            await act(async () => notifyGlobalSettingsSaved(saved.settings));
            await advance(9000);
            await click(labels.retry);
            await advance(2000);
            expect(panel.textContent).toContain(`${labels.autoSync}: ${pollingIntervalMs / 1000} ${labels.seconds}`);
            await advance(pollingIntervalMs - 1);
            expect(load).toHaveBeenCalledTimes(2);
            await advance(1);
            expect(load).toHaveBeenCalledTimes(3);
            expectLocalOnly();
        }
    );

    test.each([500, 9000])('a lost reactivation reply at offset %i cannot overwrite a successful poll', async elapsed => {
        vi.doMock(visibility, () => ({ useRouterVisibility: () => true }));
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const { panel, load, post, expectLocalOnly } = await openProject('state=inactive&retry=lost-ack&poll=on');
        await advance(elapsed);
        button(labels.reloadRouter).focus();
        await click(labels.reloadRouter);
        await advance(2000);
        expectLocalMessage(panel, labels.reinitializeUnconfirmed);
        await advance(12999 - elapsed - 2000);
        expect(panel.textContent).toContain(`${labels.autoSync}: 3 ${labels.seconds}`);
        expect(panel.textContent).not.toContain(labels.inactiveSession);
        expect(document.activeElement === button(labels.refresh)).toBe(true);
        expect(load).toHaveBeenCalledTimes(2);
        await advance(1);
        expect(load).toHaveBeenCalledTimes(3);
        expect(post).toHaveBeenCalledOnce();
        await click(labels.refresh);
        expect(panel.textContent).not.toContain(labels.reinitializeUnconfirmed);
        expectLocalOnly();
    });

    test('a workset refusal keeps the earlier read failure until the scheduled recovery', async () => {
        vi.doMock(visibility, () => ({ useRouterVisibility: () => true }));
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const { panel, load, expectLocalOnly } = await openProject('example=logging&poll=on&state=logging&workset=busy&project=incomplete');
        await click(labels.auditProject);
        await enterPath('local');
        await click(labels.saveProject);
        await click(labels.memory);
        expectLocalMessage(panel, labels.invalidRouterState);
        const before = load.mock.calls.length;
        await click(labels.release);
        await advance(9999);
        expectLocalMessage(panel, labels.worksetBusy);
        expectLocalMessage(panel, labels.invalidRouterState);
        expect(panel.textContent).toContain(`${labels.autoSync}: 10 ${labels.seconds}`);
        expect(load).toHaveBeenCalledTimes(before);
        await advance(1);
        expect(load).toHaveBeenCalledTimes(before + 1);
        expect(panel.textContent).not.toContain(labels.invalidRouterState);
        expectLocalMessage(panel, labels.worksetBusy);
        expect(panel.textContent).toContain(`${labels.autoSync}: 3 ${labels.seconds}`);
        await click(labels.release);
        expect(panel.textContent).not.toContain(labels.worksetBusy);
        await click(labels.auditProject);
        expect(panel.querySelector<HTMLInputElement>('[name=instructionsRoot]')?.value).toBe('local');
        expectLocalOnly();
    });

    test('a skipped poll during a rejected project save preserves the earlier backoff', async () => {
        vi.doMock(visibility, () => ({ useRouterVisibility: () => true }));
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const { panel, load, expectLocalOnly } = await openProject('example=logging&poll=on&project=slow-error');
        await click(labels.auditProject);
        load.mockRejectedValueOnce(new Error('private-read'));
        await click(labels.refresh);
        await click(labels.saveProject);
        await click(labels.memory);
        const before = load.mock.calls.length;
        await advance(9999);
        expectLocalMessage(panel, labels.routerRequestFailed);
        expect(panel.textContent).toContain(`${labels.autoSync}: 10 ${labels.seconds}`);
        expect(load).toHaveBeenCalledTimes(before);
        await advance(1);
        expect(load).toHaveBeenCalledTimes(before + 1);
        expect(panel.textContent).toContain(`${labels.autoSync}: 3 ${labels.seconds}`);
        expectLocalOnly();
    });

    test('only an inactive session retries through reinitialization, including a refusal', async () => {
        const { panel, post, load, expectLocalOnly } = await openProject('state=inactive');
        expectLocalMessage(panel, labels.inactiveSession);
        post.mockRejectedValueOnce(new Error('session is not active in this DSH process'));
        await click(labels.reloadRouter);
        expectLocalMessage(panel, labels.inactiveSession);
        await click(labels.reloadRouter);
        expect(button(labels.refresh).disabled).toBe(false);
        expect(post.mock.calls.map(call => call[1])).toEqual(['reinitialize', 'reinitialize']);
        expect(load).toHaveBeenCalledTimes(2);
        expectLocalOnly();
    });

    test.each([
        ['release', 'worksetBusy'],
        ['reset', 'resetBusy']
    ] as const)('a busy session refuses %s locally and allows retry', async (action, reason) => {
        vi.doMock(visibility, () => ({ useRouterVisibility: () => true }));
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const { panel, render, post, expectLocalOnly } = await openProject('workset=busy');
        await click(labels[action]);
        await act(async () => {
            await vi.advanceTimersByTimeAsync(3000);
        });
        expectLocalMessage(panel, labels[reason]);
        await render('en');
        expectLocalMessage(panel, locales.en[reason]);
        expect(panel.textContent).toContain('src/ui/Dialog.tsx');
        await click(locales.en[action]);
        expect(panel.textContent).not.toContain(locales.en[reason]);
        expect(panel.textContent).toContain(locales.en.noPaths);
        expect(post).toHaveBeenCalledTimes(2);
        expectLocalOnly();
    });

    test('project diagnostics contain only the operation and a safe error code', async () => {
        const diagnostic = vi.spyOn(console, 'error').mockImplementation(() => {});
        const { post, expectLocalOnly } = await openProject('example=logging&project=incomplete&state=logging&audit=delete-error');
        const check = (operation: string, errorCode: string) => {
            expect(diagnostic).toHaveBeenCalledExactlyOnceWith('Agents Router project operation failed', {
                event: 'router_project',
                operation,
                errorCode
            });
            diagnostic.mockClear();
        };
        await click(labels.auditProject);
        await click(labels.saveProject);
        check('save_project', 'invalid_response');
        await click(labels.refresh);
        check('load_state', 'invalid_response');
        post.mockRejectedValueOnce(new Error('HTTP 503 private-fragment'));
        await click(labels.saveProject);
        check('save_project', 'request_failed');
        vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockRejectedValue(new Error('private-clipboard')) } });
        await click(labels.copyLog);
        check('copy_log', 'clipboard_failed');
        await click(labels.deleteLog);
        check('delete_log', 'request_failed');
        await click(labels.deleteLog);
        await click(labels.saveProject);
        expect(diagnostic).not.toHaveBeenCalled();
        expectLocalOnly();
    });

    test('release, add, refresh and reset each update the workset once', async () => {
        const { panel, post, expectLocalOnly } = await openProject();
        await click(labels.release);
        expect(panel.textContent).toContain(labels.noPaths);
        const path = 'src/server/store.ts';
        const input = await enterPath(` ${path} `);
        await click(labels.add);
        expect(input.value).toBe('');
        expect(panel.querySelector('li code')?.textContent).toBe(path);
        await click(labels.refresh);
        expect(panel.querySelector('li code')?.textContent).toBe(path);
        await click(labels.reset);
        expect(panel.textContent).toContain(labels.noPaths);
        expect(post.mock.calls.map(([, route, body]) => [route, body])).toEqual([
            ['workset', { action: 'release', path: 'src/ui/Dialog.tsx' }],
            ['workset', { action: 'add', path }],
            ['refresh', {}],
            ['reset', {}]
        ]);
        expectLocalOnly();
    });

    test('diagnosis replaces the local result without adding inspected paths to the workset', async () => {
        const { panel, post, expectLocalOnly } = await openProject();
        await click(`${labels.diagnostics} (1)`);
        expect(panel.textContent).toContain('src/legacy/');
        const common = 'agents/agents.md';
        const keyboard = 'agents/front/rules/keyboard.md';
        const storage = 'agents/server/rules/storage.md';
        const checks = [
            { path: 'src/ui/Dialog.tsx', applied: [common, keyboard], skipped: [storage] },
            { path: 'src/server/store.ts', applied: [common, storage], skipped: [keyboard] },
            { path: 'src/other.ts', applied: [common], skipped: [keyboard, storage] }
        ];
        for (const { path, applied, skipped } of checks) {
            await enterPath(path);
            await click(labels.check);
            const groups = [...panel.querySelectorAll('article h3')].map(heading => ({
                title: heading.textContent,
                paths: Array.from(heading.parentElement?.querySelectorAll('code') ?? [], code => code.textContent)
            }));
            expect(groups).toEqual([
                { title: labels.connected, paths: applied },
                { title: labels.skippedRules, paths: skipped }
            ]);
        }
        await click(labels.memory);
        expect(Array.from(panel.querySelectorAll('li code'), code => code.textContent)).toEqual(['src/ui/Dialog.tsx']);
        expect(post.mock.calls.map(([, route, body]) => [route, body])).toEqual(checks.map(({ path }) => ['diagnose', { path }]));
        expectLocalOnly();
    });

    test.each([
        { locale: 'ru', query: 'example=filled', catalog: false },
        { locale: 'en', query: 'example=long', catalog: true },
        { locale: 'ru', query: 'file=missing', catalog: true },
        { locale: 'en', query: 'file=unavailable', catalog: false }
    ] as const)('a rule link in $query handles opening inside the demo', async ({ locale, query, catalog }) => {
        const { panel, post, modal, expectLocalOnly } = await openProject(query, locale);
        if (catalog) await click(`${locales[locale].catalog} (3)`);
        const link = panel.querySelector<HTMLAnchorElement>('a[href$="keyboard.md"]');
        const summary = link?.closest('details')?.querySelector('summary');
        if (!link || !summary) throw new Error('Missing keyboard rule');
        await act(async () => summary.click());
        const event = new MouseEvent('click', { bubbles: true, cancelable: true });
        await act(async () => {
            link.focus();
            link.dispatchEvent(event);
        });
        expect(event.defaultPrevented).toBe(true);
        const { rulesFor } = await import('./src/data/fixtures.ts');
        const path = rulesFor([]).find(rule => rule.sourcePath === link.textContent)?.filePath;
        expect(path).toBeDefined();
        expect(post).toHaveBeenCalledExactlyOnceWith('demo', 'open-file', { path }, expect.any(AbortSignal));
        if (query.startsWith('file=')) {
            expectLocalMessage(panel, locales[locale][query === 'file=missing' ? 'ruleFileMissing' : 'fileOpeningUnavailable']);
        } else {
            expect(host.querySelectorAll(modal)).toHaveLength(1);
            const preview = host.querySelector(modal);
            expect(preview?.textContent).toContain(demoLabels[locale].filePreview);
            expect(preview?.querySelector('code')?.textContent).toBe(path);
            expect(preview?.textContent).toContain(demoLabels[locale].filePreviewHint);
            expect(document.activeElement).toBe(preview);
            await act(async () => {
                document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
            });
            expect(document.activeElement).toBe(link);
        }
        expect(host.querySelector(modal)).toBeNull();
        expectLocalOnly();
    });

    test('a failed state update cannot hide a file refusal on the next tab', async () => {
        const { panel, expectLocalOnly } = await openProject('example=logging&state=logging&file=missing');
        await click(labels.auditProject);
        await click(labels.saveProject);
        await click(`${labels.catalog} (3)`);
        const link = panel.querySelector<HTMLAnchorElement>('a[href$="keyboard.md"]');
        if (!link) throw new Error('Missing keyboard rule');
        await act(async () => link.click());
        expectLocalMessage(panel, labels.invalidRouterState);
        expectLocalMessage(panel, labels.ruleFileMissing);
        await click(labels.refresh);
        expect(panel.textContent).not.toContain(labels.invalidRouterState);
        expect(panel.textContent).not.toContain(labels.ruleFileMissing);
        expectLocalOnly();
    });

    test('leaving the panel cancels file opening without an error report', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const diagnostic = vi.spyOn(console, 'error').mockImplementation(() => {});
        const { panel, post, expectLocalOnly } = await openProject('file=slow');
        const link = panel.querySelector<HTMLAnchorElement>('a[href$="keyboard.md"]');
        if (!link) throw new Error('Missing keyboard rule');
        await act(async () => link.click());
        expect(post).toHaveBeenCalledOnce();
        await act(async () => root.render(null));
        expect(post.mock.calls[0]?.[3]?.aborted).toBe(true);
        await act(async () => {
            await vi.advanceTimersByTimeAsync(2000);
        });
        expect(diagnostic).not.toHaveBeenCalled();
        expectLocalOnly();
    });

    test('a path absent from the demo catalog cannot open a preview', async () => {
        const { modal, expectLocalOnly } = await openProject();
        const { request } = await import('./src/data/api.ts');
        const body = JSON.stringify({ sessionId: 'demo', path: '/demo/atlas/other.md' });
        await expect(request('/open-file', { method: 'POST', body })).rejects.toThrow('rule file is not available in this session');
        expect(host.querySelector(modal)).toBeNull();
        expectLocalOnly();
    });

    test('an invalid instructions root stays editable and a corrected save is acknowledged only in the panel', async () => {
        const { panel, post, expectLocalOnly } = await openProject();
        await click(labels.auditProject);
        const status = button(labels.saveProject).previousElementSibling;
        expect(status?.textContent).toBe('');
        const input = await enterPath('../outside');
        await click(labels.saveProject);
        const error = labels.invalidProjectRoot;
        expect(input.closest('label')?.textContent).toContain(error);
        expect(document.activeElement).toBe(input);
        expect(input.value).toBe('../outside');
        expect(panel.textContent).not.toContain(labels.saved);
        await enterPath('demo-rules');
        await click(labels.saveProject);
        expect(panel.textContent).not.toContain(error);
        expect(panel.textContent).toContain('/demo/atlas/demo-rules');
        expectLocalMessage(panel, labels.saved);
        expect(status?.textContent).toBe(labels.saved);
        await enterPath('../outside');
        expect(panel.textContent).not.toContain(labels.saved);
        await click(labels.saveProject);
        expect(input.closest('label')?.textContent).toContain(error);
        expect(status?.textContent).toBe('');
        expect(panel.textContent).not.toContain(labels.saved);
        expect(post.mock.calls.map(([, route]) => route)).toEqual(['settings']);
        expectLocalOnly();
    });

    test.each([
        ['instructionsRoot', '', 'missingProjectRoot'],
        ['rulesFolder', 'foo/bar', 'projectNameOnly'],
        ['skillsFolder', 'RULES', 'distinctProjectFolders'],
        ['mainFile', '..', 'projectNameOnly'],
        ['tokenBudget', '0', 'invalidProjectBudget'],
        ['rootInstructionFileNames', 'ok.md\nfoo/bar', 'projectNamesOnly'],
        ['instructionDirectoryNames', '..', 'projectNamesOnly']
    ] as const)('localizes the correction for %s before sending the draft', async (name, value, reason) => {
        const { panel, post, render, expectLocalOnly } = await openProject();
        await click(labels.auditProject);
        const field = await enterPath(value, `main form [name="${name}"]`);
        await click(labels.saveProject);
        expect(field.closest('label')?.textContent).toContain(labels[reason]);
        expect(document.activeElement).toBe(field);
        await render('en');
        expect(field.closest('label')?.textContent).toContain(locales.en[reason]);
        expect(panel.textContent).not.toContain(labels[reason]);
        expect(panel.textContent).not.toContain(locales.en.saveProjectFailed);
        expect(post).not.toHaveBeenCalled();
        expectLocalOnly();
    });

    test.each([
        { ok: true, settings: {} },
        { settings: { instructionsRoot: 'incomplete' } },
        { settings: 'wrong type' },
        { settings: { ...DEFAULT_PROJECT_SETTINGS, rootInstructionFileNames: 5 } },
        { settings: { ...DEFAULT_PROJECT_SETTINGS, logCategories: { events: true } } },
        { ok: false, settings: DEFAULT_PROJECT_SETTINGS }
    ])('bad project acknowledgement %# leaves a retryable draft', async reply => {
        const { panel, post, load, expectLocalOnly } = await openProject();
        await click(labels.auditProject);
        const input = await enterPath('keep');
        post.mockResolvedValueOnce(reply);
        await click(labels.saveProject);
        expect(input.isConnected).toBe(true);
        expect(input.value).toBe('keep');
        expect(load).toHaveBeenCalledOnce();
        expectLocalMessage(panel, labels.saveProjectFailed);
        await click(labels.saveProject);
        expectLocalMessage(panel, labels.saved);
        expect(panel.textContent).toContain('/demo/atlas/keep');
        expect(post).toHaveBeenCalledTimes(2);
        expectLocalOnly();
    });

    test('a failed request reports the refusal without discarding newer input', async () => {
        const { panel, post, expectLocalOnly } = await openProject();
        await click(labels.auditProject);
        await enterPath('first');
        const pending = Promise.withResolvers<never>();
        post.mockReturnValueOnce(pending.promise);
        await click(labels.saveProject);
        const input = await enterPath('second');
        await act(async () => pending.reject(new Error('HTTP 503 private-fragment')));
        expect(input.value).toBe('second');
        expectLocalMessage(panel, labels.saveProjectFailed);
        expect(panel.textContent).not.toContain('private-fragment');
        await enterPath('second-updated');
        expectLocalMessage(panel, labels.saveProjectFailed);
        await click(labels.saveProject);
        expectLocalMessage(panel, labels.saved);
        expect(panel.textContent).toContain('/demo/atlas/second-updated');
        expectLocalOnly();
    });

    test('the demo can retry a partial acknowledgement without refreshing away the draft', async () => {
        const { panel, expectLocalOnly } = await openProject('project=incomplete');
        await click(labels.auditProject);
        const input = await enterPath('demo-rules');
        await click(labels.saveProject);
        expectLocalMessage(panel, labels.saveProjectFailed);
        expect(input.value).toBe('demo-rules');
        await click(labels.saveProject);
        expectLocalMessage(panel, labels.saved);
        expectLocalOnly();
    });

    test.each(['allowed', 'denied'])('copying the audit log with clipboard access %s never publishes a notification', async access => {
        const { panel, post, audit, expectLocalOnly } = await openProject();
        const writeText = vi.fn<Clipboard['writeText']>().mockResolvedValue(undefined);
        if (access === 'denied') writeText.mockRejectedValue(new Error('Clipboard denied'));
        vi.stubGlobal('navigator', { clipboard: { writeText } });
        await click(labels.auditProject);
        const log = panel.querySelector('pre');
        const { initialAudit } = await import('./src/data/fixtures.ts');
        expect(log?.textContent).toBe(initialAudit);
        await click(labels.copyLog);
        expect(writeText).toHaveBeenCalledExactlyOnceWith(initialAudit);
        expectLocalMessage(panel, access === 'denied' ? labels.copyLogFailed : labels.copied);
        expect(log?.closest('article')?.textContent).toContain(access === 'denied' ? labels.copyLogFailed : labels.copied);
        expect(panel.textContent).not.toContain(access === 'denied' ? labels.copied : labels.copyLogFailed);
        expect(panel.textContent).not.toContain('Clipboard denied');
        expect(log?.textContent).toBe(initialAudit);
        expect(post).not.toHaveBeenCalled();
        expect(audit).toHaveBeenCalledOnce();
        expectLocalOnly();
    });

    test('a late copy cannot replace deletion, discard a project edit or revive a translated success', async () => {
        const { panel, render, expectLocalOnly } = await openProject();
        const pending = Promise.withResolvers<void>();
        vi.stubGlobal('navigator', { clipboard: { writeText: () => pending.promise } });
        await click(labels.auditProject);
        await click(labels.saveProject);
        await render('en');
        expectLocalMessage(panel, locales.en.saved);
        const input = await enterPath('my-rules');
        await click(locales.en.copyLog);
        await click(locales.en.deleteLog);
        await act(async () => pending.resolve());
        expect(input.value).toBe('my-rules');
        expectLocalMessage(panel, locales.en.deleted);
        expect(panel.textContent).not.toContain(locales.en.copied);
        expect(panel.textContent).not.toContain(locales.en.saved);
        expectLocalOnly();
    });

    test.each(['second', 'agents'])('changing the root to %s during a save is not acknowledged or lost on refresh', async next => {
        const { panel, post, expectLocalOnly } = await openProject();
        await click(labels.auditProject);
        await enterPath('first');
        const pending = Promise.withResolvers<void>();
        const { request } = await import('./src/data/api.ts');
        post.mockImplementationOnce(async (sessionId, route, body) => {
            await pending.promise;
            return request(`/${route}`, { method: 'POST', body: JSON.stringify({ sessionId, ...body }) });
        });
        await click(labels.saveProject);
        expect(button(labels.saveProject).disabled).toBe(true);
        const input = await enterPath(next);
        await act(async () => pending.resolve());
        expect(input.value).toBe(next);
        expect(panel.textContent).not.toContain(labels.saved);
        await click(labels.saveProject);
        expect(panel.textContent).toContain(`/demo/atlas/${next}`);
        expectLocalMessage(panel, labels.saved);
        expectLocalOnly();
    });

    test.each(['late-ack', 'late-write'])('polling cannot turn a transient %s snapshot into a project edit', async scenario => {
        vi.doMock(visibility, () => ({ useRouterVisibility: () => true }));
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const { panel, load, post, expectLocalOnly } = await openProject(`example=logging&poll=on&project=${scenario}`);
        const revert = scenario === 'late-ack';
        await click(labels.auditProject);
        await enterPath('first');
        if (revert) await act(async () => logging().click());
        expect(logging().checked).toBe(true);
        const before = load.mock.calls.length;
        await click(labels.saveProject);
        if (revert) {
            await enterPath('agents');
            await act(async () => logging().click());
        }
        await click(labels.memory);
        await act(async () => {
            await vi.advanceTimersByTimeAsync(3200);
        });
        await click(labels.auditProject);
        expect(button(labels.saveProject).disabled).toBe(true);
        await act(async () => {
            await vi.advanceTimersByTimeAsync(1800);
        });
        expect(logging().checked).toBe(!revert);
        expect(panel.querySelector<HTMLInputElement>('[name=instructionsRoot]')?.value).toBe(revert ? 'agents' : 'first');
        expect(panel.querySelector<HTMLInputElement>('[name=tokenBudget]')?.value).toBe('32000');
        expect(panel.textContent?.includes(labels.saved)).toBe(!revert);
        expect(load).toHaveBeenCalledTimes(before + 1);
        await click(labels.refresh);
        await click(labels.saveProject);
        expect(post.mock.calls[2]?.[2]).toMatchObject({
            settings: { instructionsRoot: revert ? 'agents' : 'first', projectLogging: !revert, tokenBudget: 32000 }
        });
        expectLocalMessage(panel, labels.saved);
        expectLocalOnly();
    });

    test('polling resumes on schedule after a rejected write and keeps the retryable draft', async () => {
        vi.doMock(visibility, () => ({ useRouterVisibility: () => true }));
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const { panel, load, post, expectLocalOnly } = await openProject('example=logging&poll=on&project=slow-error');
        await click(labels.auditProject);
        await enterPath('first');
        const before = load.mock.calls.length;
        await click(labels.saveProject);
        await enterPath('second');
        await click(labels.memory);
        await act(async () => {
            await vi.advanceTimersByTimeAsync(2999);
        });
        expect(load).toHaveBeenCalledTimes(before);
        await act(async () => {
            await vi.advanceTimersByTimeAsync(1);
        });
        expect(load).toHaveBeenCalledTimes(before + 1);
        await click(labels.auditProject);
        expectLocalMessage(panel, labels.saveProjectFailed);
        await click(labels.saveProject);
        expect(post.mock.calls[1]?.[2]).toMatchObject({ settings: { instructionsRoot: 'second' } });
        expectLocalMessage(panel, labels.saved);
        expectLocalOnly();
    });

    test.each([
        ['lost-ack', 'refresh'],
        ['partial-ack', 'refresh'],
        ['lost-ack', 'poll'],
        ['partial-ack', 'poll']
    ])('%s after a committed save preserves reverted fields across %s and retry', async (scenario, read) => {
        vi.doMock(visibility, () => ({ useRouterVisibility: () => true }));
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const { panel, post, expectLocalOnly } = await openProject(`example=logging&poll=on&project=${scenario}`);
        await click(labels.auditProject);
        const enabled = scenario === 'lost-ack';
        const workset = () => {
            const flag = panel.querySelectorAll<HTMLInputElement>('article:first-child fieldset input[type=checkbox]')[1];
            if (!flag) throw new Error('Missing workset category');
            return flag;
        };
        async function toggleLogging() {
            // Категории доступны только при включённом логировании проекта.
            const turningOff = logging().checked;
            if (turningOff) await act(async () => workset().click());
            await act(async () => logging().click());
            if (!turningOff) await act(async () => workset().click());
        }
        expect(logging().checked).toBe(enabled);
        await enterPath('first');
        await enterPath('FIRST.md', '[name=rootInstructionFileNames]');
        await toggleLogging();
        await click(labels.saveProject);
        expect(post.mock.calls[0]?.[2]).toMatchObject({
            settings: { instructionsRoot: 'first', projectLogging: !enabled, logCategories: { workset: false } }
        });
        await enterPath('agents');
        await enterPath('AGENTS.md', '[name=rootInstructionFileNames]');
        await toggleLogging();
        await act(async () => {
            await vi.advanceTimersByTimeAsync(5000);
        });
        expectLocalMessage(panel, labels.saveProjectFailed);
        if (read === 'poll') {
            await click(labels.memory);
            await click(labels.auditProject);
        } else await click(labels.refresh);
        expect(panel.querySelector<HTMLInputElement>('[name=tokenBudget]')?.value).toBe('21000');
        expect(panel.querySelector<HTMLInputElement>('[name=instructionsRoot]')?.value).toBe('agents');
        expect(logging().checked).toBe(enabled);
        expectLocalMessage(panel, labels.saveProjectFailed);
        await click(labels.refresh);
        await click(labels.saveProject);
        expect(post.mock.calls.at(-1)?.[2]).toEqual({
            settings: {
                ...DEFAULT_PROJECT_SETTINGS,
                projectLogging: enabled,
                tokenBudget: 21000,
                logCategories: { ...DEFAULT_PROJECT_SETTINGS.logCategories, events: false }
            }
        });
        expectLocalMessage(panel, labels.saved);
        expectLocalOnly();
    });

    test('a second refusal before reconciliation keeps both attempts until a confirmed save', async () => {
        const { panel, post, load, expectLocalOnly } = await openProject();
        const { request } = await import('./src/data/api.ts');
        await click(labels.auditProject);
        await enterPath('first');
        post.mockImplementationOnce(async (sessionId, route, body) => {
            await request(`/${route}`, { method: 'POST', body: JSON.stringify({ sessionId, ...body }) });
            throw new Error('HTTP 500');
        });
        await click(labels.saveProject);
        await enterPath('agents');
        await enterPath('14000', '[name=tokenBudget]');
        post.mockRejectedValueOnce(new Error('HTTP 503'));
        await click(labels.saveProject);
        load.mockRejectedValueOnce(new Error('HTTP 503'));
        await click(labels.refresh);
        await click(labels.refresh);
        expectLocalMessage(panel, labels.saveProjectFailed);
        await click(labels.saveProject);
        expect(post.mock.calls.at(-1)?.[2]).toMatchObject({ settings: { instructionsRoot: 'agents', tokenBudget: 14000 } });
        const settings = { ...DEFAULT_PROJECT_SETTINGS, instructionsRoot: 'external', tokenBudget: 21000 };
        await request('/settings', { method: 'POST', body: JSON.stringify({ sessionId: 'another', settings }) });
        await click(labels.refresh);
        expect(panel.querySelector<HTMLInputElement>('[name=instructionsRoot]')?.value).toBe('external');
        expect(panel.querySelector<HTMLInputElement>('[name=tokenBudget]')?.value).toBe('21000');
        expectLocalOnly();
    });

    test.each(['untouched', 'edited', 'reverted'])('refresh keeps external project settings with the root %s', async mode => {
        const { panel, post, expectLocalOnly } = await openProject('example=logging&project=external');
        await click(labels.auditProject);
        if (mode !== 'untouched') await enterPath('local');
        if (mode === 'reverted') {
            await enterPath('agents');
            await enterPath('other.md', '[name=rootInstructionFileNames]');
            await enterPath('AGENTS.md', '[name=rootInstructionFileNames]');
        }
        await click(labels.refresh);
        const rootValue = mode === 'edited' ? 'local' : 'shared';
        expect(panel.querySelector<HTMLInputElement>('[name=instructionsRoot]')?.value).toBe(rootValue);
        expect(panel.querySelector<HTMLInputElement>('[name=tokenBudget]')?.value).toBe('21000');
        await click(labels.saveProject);
        expect(post.mock.calls[1]?.[2]).toEqual({
            settings: {
                ...DEFAULT_PROJECT_SETTINGS,
                instructionsRoot: rootValue,
                projectLogging: true,
                redirectRootInstructionFiles: true,
                tokenBudget: 21000,
                rootInstructionFileNames: ['TEAM.md'],
                logCategories: { ...DEFAULT_PROJECT_SETTINGS.logCategories, events: false }
            }
        });
        expectLocalMessage(panel, labels.saved);
        expectLocalOnly();
    });

    test('a pending refresh takes the latest edit and stops overriding the field once both sessions agree', async () => {
        const { load, panel, expectLocalOnly } = await openProject('example=logging&project=external');
        await click(labels.auditProject);
        const pending = Promise.withResolvers<void>();
        const { request } = await import('./src/data/api.ts');
        load.mockImplementationOnce(async () => {
            await pending.promise;
            return request('/state?sessionId=demo');
        });
        await click(labels.refresh);
        const rootInput = await enterPath('local');
        await act(async () => pending.resolve());
        expect(rootInput.value).toBe('local');
        expect(panel.querySelector<HTMLInputElement>('[name=tokenBudget]')?.value).toBe('21000');
        for (const instructionsRoot of ['local', 'third']) {
            const settings = { ...DEFAULT_PROJECT_SETTINGS, instructionsRoot, projectLogging: true };
            await request('/settings', { method: 'POST', body: JSON.stringify({ sessionId: 'another', settings }) });
            await click(labels.refresh);
            expect(rootInput.value).toBe(instructionsRoot);
        }
        expectLocalOnly();
    });

    test('edits to separate categories survive a refresh without overwriting each other', async () => {
        const { panel, post, expectLocalOnly } = await openProject();
        await click(labels.auditProject);
        const flags = panel.querySelectorAll<HTMLInputElement>('article:first-child fieldset input[type=checkbox]');
        const workset = flags[1];
        if (!workset) throw new Error('Missing workset category');
        await act(async () => workset.click());
        const { request } = await import('./src/data/api.ts');
        const settings = {
            ...DEFAULT_PROJECT_SETTINGS,
            projectLogging: true,
            logCategories: { ...DEFAULT_PROJECT_SETTINGS.logCategories, events: false }
        };
        await request('/settings', { method: 'POST', body: JSON.stringify({ sessionId: 'another', settings }) });
        await click(labels.refresh);
        await click(labels.saveProject);
        expect(post.mock.calls[1]?.[2]).toEqual({
            settings: { ...settings, logCategories: { ...settings.logCategories, workset: false } }
        });
        expectLocalOnly();
    });

    test('a failed log read is not an empty log, a retry clears only the log failure', async () => {
        const diagnostic = vi.spyOn(console, 'error').mockImplementation(() => {});
        const { panel, post, expectLocalOnly } = await openProject('example=logging&audit=read-error&project=incomplete');
        await click(labels.auditProject);
        expectLocalMessage(panel, labels.loadLogFailed);
        expect(button(labels.deleteLog).disabled).toBe(true);
        expect(panel.querySelector('pre')).toBeNull();
        expect(diagnostic).toHaveBeenCalledExactlyOnceWith('Agents Router project operation failed', {
            event: 'router_project',
            operation: 'load_log',
            errorCode: 'request_failed'
        });
        await click(labels.saveProject);
        await click(labels.memory);
        await click(labels.auditProject);
        expect(panel.textContent).not.toContain(labels.loadLogFailed);
        expectLocalMessage(panel, labels.saveProjectFailed);
        expect(button(labels.copyLog).disabled).toBe(false);
        post.mockResolvedValueOnce({ ok: false });
        await click(labels.deleteLog);
        expectLocalMessage(panel, labels.deleteLogFailed);
        expect(button(labels.copyLog).disabled).toBe(false);
        expectLocalOnly();
    });

    test.each(['slow', 'slow-empty'])('shows progress until the %s log is received', async scenario => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const { panel, render, audit, expectLocalOnly } = await openProject(`example=logging&audit=${scenario}`);
        const { TestId } = await import('@kalex/dsh-core');
        const loading = `[data-testid="${TestId.Common.Loading}"]`;
        await click(labels.auditProject);
        expect(panel.querySelectorAll(loading)).toHaveLength(1);
        expect(panel.textContent).toContain(labels.loading);
        expect(button(labels.copyLog).disabled).toBe(true);
        await render('en');
        await advance(1999);
        expect(panel.textContent).toContain(locales.en.loading);
        expect(panel.textContent).not.toContain(locales.en.emptyLog);
        expect(panel.querySelector('pre')).toBeNull();
        await advance(1);
        expect(panel.querySelector(loading)).toBeNull();
        expect(panel.querySelector('pre')?.textContent).toContain(scenario === 'slow' ? 'workset.add' : locales.en.emptyLog);
        expect(button(locales.en.copyLog).disabled).toBe(scenario === 'slow-empty');
        expect(audit).toHaveBeenCalledOnce();
        expectLocalOnly();
    });

    test('clearing a pending log cancels the read without leaving a spinner or stale text', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const { panel, audit, expectLocalOnly } = await openProject('example=logging&audit=slow');
        await click(labels.auditProject);
        expect(panel.textContent).toContain(labels.loading);
        await click(labels.deleteLog);
        expect(audit.mock.calls[0]?.[1].aborted).toBe(true);
        expect(panel.textContent).not.toContain(labels.loading);
        expect(panel.querySelector('pre')?.textContent).toBe(labels.emptyLog);
        await advance(2000);
        expectLocalMessage(panel, labels.deleted);
        expect(panel.textContent).not.toContain(labels.loadLogFailed);
        expectLocalOnly();
    });

    test.each([false, true])('failed log operations are both visible (read finishes first: %s)', async readFirst => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const { panel, post, expectLocalOnly } = await openProject('example=logging&audit=both-errors');
        const pending = Promise.withResolvers<never>();
        if (readFirst) post.mockReturnValueOnce(pending.promise);
        await click(labels.auditProject);
        await click(labels.deleteLog);
        await advance(1999);
        expect(panel.textContent).toContain(labels.loading);
        expect(panel.textContent).not.toContain(labels.emptyLog);
        if (!readFirst) expectLocalMessage(panel, labels.deleteLogFailed);
        await advance(1);
        expect(panel.textContent).not.toContain(labels.loading);
        if (readFirst) await act(async () => pending.reject(new Error('HTTP 503')));
        expectLocalMessage(panel, labels.loadLogFailed);
        expectLocalMessage(panel, labels.deleteLogFailed);
        expect(button(labels.deleteLog).disabled).toBe(true);
        expect(panel.querySelector('pre')).toBeNull();
        await click(labels.memory);
        await click(labels.auditProject);
        expect(panel.textContent).not.toContain(labels.loadLogFailed);
        expectLocalMessage(panel, labels.deleteLogFailed);
        expect(button(labels.deleteLog).disabled).toBe(false);
        expectLocalOnly();
    });

    test('a failed clear keeps the log readable, a late read cannot undo the retry', async () => {
        const { panel, post, audit, expectLocalOnly } = await openProject();
        await click(labels.auditProject);
        post.mockRejectedValueOnce(new Error(''));
        await click(labels.deleteLog);
        expectLocalMessage(panel, labels.deleteLogFailed);
        expect(button(labels.copyLog).disabled).toBe(false);
        await click(labels.memory);
        const pending = Promise.withResolvers<{ text: string }>();
        audit.mockReturnValueOnce(pending.promise);
        await click(labels.auditProject);
        await click(labels.deleteLog);
        await act(async () => pending.resolve({ text: 'stale log' }));
        expectLocalMessage(panel, labels.deleted);
        expect(panel.querySelector('pre')?.textContent).toBe(labels.emptyLog);
        expect(button(labels.copyLog).disabled).toBe(true);
        expectLocalOnly();
    });

    test('clearing the log once leaves it empty on reopening and disables copying', async () => {
        const { panel, post, audit, expectLocalOnly } = await openProject();
        await click(labels.auditProject);
        expect(button(labels.copyLog).disabled).toBe(false);
        await click(labels.deleteLog);
        expectLocalMessage(panel, labels.deleted);
        expect(panel.querySelector('pre')?.closest('article')?.textContent).toContain(labels.deleted);
        expect(panel.querySelector('pre')?.textContent).toBe(labels.emptyLog);
        await click(labels.memory);
        await click(labels.auditProject);
        expect(panel.querySelector('pre')?.textContent).toBe(labels.emptyLog);
        expect(button(labels.copyLog).disabled).toBe(true);
        expect(post).toHaveBeenCalledExactlyOnceWith('demo', 'audit/delete', {}, expect.any(AbortSignal));
        expect(audit).toHaveBeenCalledTimes(2);
        expectLocalOnly();
    });
});
