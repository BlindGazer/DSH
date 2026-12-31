// @vitest-environment jsdom
import { OutlineSettingsIcon, TestId } from '@kalex/dsh-core';
import { act } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { DemoShell } from '../../dsh-core/demo/shared/DemoShell.tsx';
import * as notifications from '../src/client/app/proxyNotifications.ts';
import { proxyClasses } from '../src/client/app/proxyStyles.ts';
import { ProxyTestId } from '../src/shared/constants/testId.ts';
import { demoState } from '../test/fixtures/demoBackend.ts';
import {
    backend,
    button,
    byId,
    calls,
    click,
    editor,
    enter,
    get,
    host,
    input,
    prompt,
    request,
    root,
    setupSettingsEditor
} from '../test/fixtures/settingsEditor.ts';
import { ProxyDemo } from './src/ProxyDemo.tsx';

setupSettingsEditor();

async function renderDemo() {
    await act(() =>
        root.render(
            <DemoShell title="Proxy Provider">
                {({ locale, theme }) => <ProxyDemo locale={locale} theme={theme} backend={backend} />}
            </DemoShell>
        )
    );
}

// Интеграция: настоящая оболочка демо, форма, диалоги, очередь. Запросы и файлы только в памяти.
const entries = ['page', ProxyTestId.FooterBar, ProxyTestId.providerCard('openai-hub')];
const hintPath = 'svg > path[d="M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M12 11v6M12 7v.5"]';

function expectHint(scope: HTMLElement, tone: 'alertInfo' | 'alertWarn', text: string) {
    const paths = scope.querySelectorAll(hintPath);
    expect(paths).toHaveLength(1);
    const icon = paths.item(0).closest('svg');
    expect(icon?.getAttribute('aria-hidden')).toBe('true');
    expect(icon?.parentElement?.classList.contains(proxyClasses(tone))).toBe(true);
    expect(icon?.nextElementSibling?.textContent).toContain(text);
}

async function openEntry(entry: string) {
    if (entry === 'page') return;
    await click('Provider cards');
    const opener = button('Proxy settings', get(byId(entry)));
    await act(() => opener.focus());
    await click('Proxy settings', get(byId(entry)));
    expect(host.querySelectorAll(byId(ProxyTestId.Form))).toHaveLength(1);
    return opener;
}

function dialog() {
    const top = Array.from(host.querySelectorAll<HTMLElement>(byId(TestId.Common.ModalCard))).at(-1);
    if (!top) throw new Error('Missing dialog');
    return top;
}

async function pressEscape() {
    await act(async () => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    });
}

async function alt(code: string) {
    await act(async () => {
        document.dispatchEvent(new KeyboardEvent('keydown', { altKey: true, code }));
    });
}

it('shows the first-profile hint only before editing', async () => {
    await renderDemo();
    await click('Обычный вид');
    await click('Без профилей', document);
    const form = get(byId(ProxyTestId.Form));
    expectHint(form, 'alertInfo', 'Создайте первый профиль HTTP, HTTPS или SOCKS5.');
    await click('Добавить профиль');
    expect(form.querySelector(hintPath)).toBeNull();
});

it('keeps a single route conflict hint outside the filtered list', async () => {
    await renderDemo();
    await click('Обычный вид');
    await click('Конфликт', document);
    await enter(get('input[type=search]'), 'qwen');
    expectHint(get(byId(ProxyTestId.Form)), 'alertWarn', 'Прокси "Build network" применяется ко всему узлу.');
    expect(get(byId(ProxyTestId.Routes)).querySelector(hintPath)).toBeNull();
});

it('does not recreate a profile lost during a pending switch or deletion in the provider dialog', async () => {
    const notice = vi.spyOn(notifications, 'notifyProxy');
    await renderDemo();
    await click('EN');
    await openEntry(ProxyTestId.providerCard('openai-hub'));
    await click('Edit', get('[data-profile=studio]'));
    await enter(input(), 'Draft');
    await click('Edit', get('[data-profile=build]'));
    await alt('Digit2');
    await click('Discard', prompt());
    expect(dialog().textContent).toContain('This profile no longer exists.');
    expect(host.querySelector('[data-profile=build]')).toBeNull();
    await click('Delete', get('[data-profile=studio]'));
    expect(dialog().getAttribute('aria-label')).toBe('Delete profile');
    await alt('Digit1');
    expect(host.querySelector('[role=dialog][aria-label="Delete profile"]')).toBeNull();
    expect(dialog().textContent).toContain('This profile no longer exists.');
    expect(host.querySelector('[data-profile=studio]')).toBeNull();
    expect(calls('config')).toHaveLength(0);
    expect(notice).not.toHaveBeenCalled();
});

it('reconciles an unconfirmed demo route once and allows a silent retry', async () => {
    vi.useFakeTimers();
    try {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const notice = vi.spyOn(notifications, 'notifyProxy');
        await renderDemo();
        await click('EN');
        await click('Default view');
        await click('Binding failure and reload', document);
        const trigger = get(byId(TestId.Common.SelectTrigger), get(byId(ProxyTestId.Routes)));
        async function assign() {
            await act(() => trigger.click());
            await act(() => document.querySelectorAll<HTMLButtonElement>(byId(TestId.Common.SelectOption)).item(2).click());
            await act(async () => {
                await vi.advanceTimersByTimeAsync(3100);
            });
        }
        await assign();
        expect(trigger.textContent).toContain('Studio EU');
        expect(get('aside').textContent).toContain('The server did not confirm the route change.');
        expect(calls('state')).toHaveLength(1);
        await assign();
        expect(trigger.textContent).toContain('Build network');
        expect(calls('bind')).toHaveLength(2);
        expect(notice).toHaveBeenCalledExactlyOnceWith('bindUnconfirmed', 'error');
    } finally {
        vi.useRealTimers();
    }
});

it.each(entries)('preserves a one-shot save failure on entry and clears a private draft on access loss in %s', async entry => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const notice = vi.spyOn(notifications, 'notifyProxy');
    await renderDemo();
    await click('EN');
    await click('Save failure');
    await openEntry(entry);
    await click('Edit', get('[data-profile=build]'));
    await enter(input('input[type=password]'), 'synthetic');
    await click('Save', editor());
    expect(get('aside[data-severity=error]').textContent).toContain('Could not save the profile.');
    expect(input('input[type=password]').value).toBe('synthetic');
    await click('Dismiss notification', get('aside'));
    await click('Save', editor());
    expect(calls('config')).toHaveLength(2);
    await click('Edit', get('[data-profile=build]'));
    await enter(input('input[type=password]'), 'unsaved');
    await alt('KeyR');
    expect(host.querySelector(byId(ProxyTestId.Form))).toBeNull();
    await click('Retry');
    expect(host.querySelector(byId(ProxyTestId.Editor))).toBeNull();
    expect(notice).toHaveBeenCalledExactlyOnceWith('Failed to save profile', 'error');
});

it.each(entries)('keeps diagnostics and a missing profile local to the open draft in %s', async entry => {
    const notice = vi.spyOn(notifications, 'notifyProxy');
    await renderDemo();
    await click('EN');
    await click('TCP failure');
    await openEntry(entry);
    await click('Edit', get('[data-profile=studio]'));
    await enter(input(), 'Unsaved change');
    await click('Test connection');
    expect(editor().textContent).toContain('Could not connect to the proxy over TCP');
    await click('Test connection');
    expect(editor().textContent).toContain('TCP: 18 ms. HTTP response: 200 (86 ms)');
    await alt('KeyP');
    expect(host.querySelector('[data-profile=studio]')).toBeNull();
    expect(editor().textContent).toContain('This profile no longer exists.');
    expect(input().value).toBe('Unsaved change');
    await click('Save', editor());
    expect(calls('config')).toHaveLength(0);
    expect(notice).not.toHaveBeenCalled();
});

it.each(entries)('counts only assigned deletions and restores the original trigger in %s', async entry => {
    const notice = vi.spyOn(notifications, 'notifyProxy');
    await renderDemo();
    await click('EN');
    const opener = await openEntry(entry);
    await click('Delete', get('[data-profile=build]'));
    expect(host.querySelector('[data-profile=build]')).toBeNull();
    await click('Delete', get('[data-profile=studio]'));
    expect(dialog().textContent).toContain('OpenAI Hub');
    await click('Cancel', dialog());
    expect(notice).not.toHaveBeenCalled();
    await click('Delete', get('[data-profile=studio]'));
    await click('Delete', dialog());
    expect(get('aside[data-severity=success]').textContent).toContain('Assignments removed: 1.');
    expect(notice).toHaveBeenCalledExactlyOnceWith('deleteSuccess', 'success', 1);
    if (opener) {
        await pressEscape();
        expect(button('Proxy settings', get(byId(entry))) === opener).toBe(true);
        expect(document.activeElement === opener).toBe(true);
    }
});

it.each(entries)('shows a newly assigned provider before confirming a deletion in %s', async entry => {
    const notice = vi.spyOn(notifications, 'notifyProxy');
    await renderDemo();
    await click('EN');
    await openEntry(entry);
    await click('Delete', get('[data-profile=studio]'));
    expect(dialog().textContent).toContain(
        'Profile "Studio EU" is assigned to: OpenAI Hub. Deleting the profile removes these assignments.'
    );
    await alt('KeyB');
    expect(dialog().textContent).toContain('Assignments changed. Review the list before deleting the profile.');
    expect(dialog().textContent).toContain('OpenAI Hub, DeepSeek Account');
    expect(calls('config')).toHaveLength(0);
    expect(notice).not.toHaveBeenCalled();
    await click('Delete', dialog());
    expect(calls('config')).toHaveLength(1);
    expect(get('aside[data-severity=success]').textContent).toContain('Assignments removed: 2.');
    expect(notice).toHaveBeenCalledExactlyOnceWith('deleteSuccess', 'success', 2);
});

it.each(['config', 'bind', 'import'] as const)('shows an applied %s after losing the reply, without a second write', async operation => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const notice = vi.spyOn(notifications, 'notifyProxy');
    await renderDemo();
    await click('EN');
    await click('Default view');
    await click('Demo file picker', document);
    await click('Lost reply after write');
    const reads = calls('state').length;
    if (operation === 'config') {
        await click('Edit', get('[data-profile=studio]'));
        await enter(input(), 'Updated');
        await click('Save', editor());
        expect(input().value).toBe('Updated');
        expect(get('[data-profile=studio]').textContent).toContain('Updated');
    } else if (operation === 'bind') {
        const trigger = get(byId(TestId.Common.SelectTrigger), get(byId(ProxyTestId.Routes)));
        await act(() => trigger.click());
        await act(() => document.querySelectorAll<HTMLButtonElement>(byId(TestId.Common.SelectOption)).item(2).click());
        expect(trigger.textContent).toContain('Build network');
    } else {
        await click('Import');
        await click('Empty profile list', dialog());
        expect(host.querySelector('[data-profile]')).toBeNull();
    }
    expect(get('aside').textContent).toContain('The server did not confirm');
    expect(get('aside').textContent).not.toContain('Try again');
    await click('RU');
    expect(get('aside').textContent).toContain('Сервер не подтвердил');
    expect(get('aside').textContent).not.toContain('Повторите');
    await click('Закрыть уведомление', get('aside'));
    expect(host.querySelector('aside')).toBeNull();
    expect(calls(operation)).toHaveLength(1);
    expect(calls('state')).toHaveLength(reads + 1);
    expect(notice).toHaveBeenCalledExactlyOnceWith(operation === 'config' ? 'saveUnconfirmed' : `${operation}Unconfirmed`, 'error');
});

it.each(entries)('reloads an applied deletion once without offering a second deletion in %s', async entry => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const notice = vi.spyOn(notifications, 'notifyProxy');
    await renderDemo();
    await click('EN');
    await click('Lost reply after write');
    await openEntry(entry);
    const reads = calls('state').length;
    await click('Delete', get('[data-profile=studio]'));
    await click('Delete', dialog());
    expect(calls('config')).toHaveLength(1);
    expect(calls('state')).toHaveLength(reads + 1);
    expect(host.querySelector('[role=dialog][aria-label="Delete profile"]')).toBeNull();
    expect(host.querySelector('[data-profile=studio]')).toBeNull();
    expect(get('[data-profile=build]').textContent).toContain('Build network');
    expect(get('aside[data-severity=error]').textContent).toContain(
        'The server did not confirm deletion. The profile is no longer in the refreshed list.'
    );
    expect(notice).toHaveBeenCalledExactlyOnceWith('deleteUnconfirmed', 'error');
});

it.each(entries)('uses synthetic file selection and download callbacks with the real controls in %s', async entry => {
    const notice = vi.spyOn(notifications, 'notifyProxy');
    await renderDemo();
    await click('EN');
    await click('Default view');
    await click('Demo file picker', document);
    await click('Import or export failure');
    await openEntry(entry);
    const form = get(byId(ProxyTestId.Form));
    const start = button('Import', form);
    await act(() => start.focus());
    await click('Import', form);
    expect(dialog().matches('[role=dialog][aria-label="Demo file picker"]')).toBe(true);
    expect(host.querySelector('input[type=file]')).toBeNull();
    await pressEscape();
    expect(document.activeElement === start).toBe(true);
    await click('Import', form);
    await click('Invalid format', dialog());
    expect(form.textContent).toContain('Invalid import file: "profiles" array is required');
    await click('Import', form);
    await click('Broken JSON', dialog());
    expect(form.textContent).toContain('Invalid JSON file for proxy settings import');
    for (const file of ['Incomplete profile', 'Mixed credential formats', 'Incomplete protected file']) {
        await click('Import', form);
        await click(file, dialog());
        expect(get('[role=alert]', form).textContent).toContain('Invalid proxy settings file. Check the profiles and assignments.');
        expect(host.querySelector('input[type=password]')).toBeNull();
        expect(document.activeElement === start).toBe(true);
    }
    expect(get('[data-profile=build]').textContent).toContain('d***o');
    expect(get(byId(TestId.Common.SelectTrigger), get(byId(ProxyTestId.Routes))).textContent).toContain('Studio EU');
    expect(calls('import')).toHaveLength(0);
    expect(notice).not.toHaveBeenCalled();
    await click('Import', form);
    await click('Password-protected file', dialog());
    await enter(get('input[type=password]', dialog()), 'synthetic');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await click('Import', dialog());
    expect(get('aside[data-severity=error]').textContent).toContain('Could not import settings. Try again.');
    await click('Dismiss notification', get('aside'));
    await click('Import', dialog());
    expect(document.activeElement === start).toBe(true);
    expect(get('aside[data-severity=success]').textContent).toContain('Imported 2 profiles.');
    await click('Dismiss notification', get('aside'));
    await click('Import', form);
    await click('Password-protected file', dialog());
    await click('Skip credentials', dialog());
    expect(get('aside[data-severity=warning]').textContent).toContain(
        'Imported 2 profiles. Skipped credentials from the file. Check the saved credentials before connecting.'
    );
    expect(get('[data-profile=build]').textContent).toContain('d***o');
    await click('Dismiss notification', get('aside'));
    const download = button('Export', form);
    await act(() => download.focus());
    await click('Export', form);
    await click('Export', dialog());
    expect(host.textContent).toContain('Downloads started: 1');
    expect(document.activeElement === download).toBe(true);
    expect(calls('export')).toHaveLength(1);
    expect(calls('import')).toHaveLength(3);
    expect(notice.mock.calls).toEqual([
        ['Failed to import proxy configuration', 'error'],
        ['importSuccess', 'success', 2],
        ['importWithoutCredentials', 'warning', 2]
    ]);
});

it.each(entries)('never reuses credentials by name when the imported profile ID changes in %s', async entry => {
    const notice = vi.spyOn(notifications, 'notifyProxy');
    await renderDemo();
    await click('EN');
    await click('Default view');
    await click('Demo file picker', document);
    await openEntry(entry);
    expect(get('[data-profile=build]').textContent).toContain('d***o');
    await click('Import');
    await click('Protected file with a new ID', dialog());
    await click('Skip credentials', dialog());
    expect(host.querySelector('[data-profile=build]')).toBeNull();
    const profile = get('[data-profile=build-new]');
    expect(profile.textContent).toContain('Build network');
    expect(profile.textContent).toContain('Credentials missing');
    expect(profile.textContent).not.toContain('d***o');
    expect(notice).toHaveBeenCalledExactlyOnceWith('importWithoutCredentials', 'warning', 2);
    await click('Edit', profile);
    expect(input('input[type=password]').value).toBe('');
    expect(editor().textContent).not.toContain('saved encrypted');
});

it('imports an intentionally empty list rather than treating it as a damaged profile', async () => {
    const notice = vi.spyOn(notifications, 'notifyProxy');
    await renderDemo();
    await click('EN');
    await click('Default view');
    await click('Demo file picker', document);
    await click('Import');
    await click('Empty profile list', dialog());
    expect(calls('import')).toHaveLength(1);
    expect(host.querySelector('[data-profile]')).toBeNull();
    expect(get('aside[data-severity=success]').textContent).toContain('Imported 0 profiles.');
    expect(notice).toHaveBeenCalledExactlyOnceWith('importSuccess', 'success', 0);
});

it('retries synthetic read and download errors without leaking file data or starting a real download', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const notice = vi.spyOn(notifications, 'notifyProxy');
    await renderDemo();
    await click('EN');
    await click('Default view');
    await click('Demo file picker', document);
    await click('Import');
    await click('Read failure', dialog());
    expect(calls('import')).toHaveLength(0);
    expect(get('aside').textContent).toContain('Could not import settings. Try again.');
    await click('Dismiss notification', get('aside'));
    await click('Import');
    await click('File without a password', dialog());
    expect(get('aside').textContent).toContain('Imported 2 profiles.');
    expect(get('[data-profile=build]').textContent).not.toMatch(/d\*\*\*o|Credentials missing|Auth \(/);
    await click('Dismiss notification', get('aside'));
    await click('Download failure');
    await click('Export');
    await click('Export', dialog());
    expect(get('aside').textContent).toContain('Could not export settings. Try again.');
    expect(host.textContent).toContain('Downloads started: 0');
    await click('Export', dialog());
    expect(host.textContent).toContain('Downloads started: 1');
    expect(download).not.toHaveBeenCalled();
    expect(notice.mock.calls).toEqual([
        ['Failed to import proxy configuration', 'error'],
        ['importSuccess', 'success', 2],
        ['Failed to export proxy configuration', 'error']
    ]);
});

it('does not let the opening refresh override Alt+R before Retry', async () => {
    await renderDemo();
    await click('EN');
    const response = Promise.withResolvers<Response>();
    request.mockReturnValueOnce(response.promise);
    await openEntry(ProxyTestId.providerCard('openai-hub'));
    await alt('KeyR');
    await act(async () => response.resolve(Response.json({ ...demoState(), ok: true })));
    expect(dialog().textContent).toContain('Only the DSH owner');
    expect(host.querySelector(byId(ProxyTestId.Form))).toBeNull();
    await click('Retry', dialog());
    expect(get('[data-profile=studio]').textContent).toContain('Studio EU');
    expect(calls('state')).toHaveLength(2);
});

it.each([ProxyTestId.providerCard('openai-hub'), ProxyTestId.providerCard('deepseek-account'), ProxyTestId.FooterBar])(
    'returns to the same entry after access recovery and Escape: %s',
    async entry => {
        await renderDemo();
        await click('EN');
        const original = await openEntry(entry);
        await alt('KeyR');
        expect(dialog().textContent).toContain('Only the DSH owner');
        if (entry !== ProxyTestId.FooterBar) expect(original?.isConnected).toBe(false);
        await act(() => button('Retry', dialog()).focus());
        await click('Retry', dialog());
        expect(get('[data-profile=studio]').textContent).toContain('Studio EU');
        expect(document.activeElement === button('Add profile', dialog())).toBe(true);
        await pressEscape();
        expect(document.activeElement === button('Proxy settings', get(byId(entry)))).toBe(true);
        expect(calls('state')).toHaveLength(2);
        expect(host.querySelector('aside')).toBeNull();
    }
);

it('returns to the Models footer when the provider action remains unavailable', async () => {
    await renderDemo();
    await click('EN');
    await openEntry(ProxyTestId.providerCard('openai-hub'));
    await alt('KeyR');
    await pressEscape();
    const footer = button('Proxy settings', get(byId(ProxyTestId.FooterBar)));
    expect(document.activeElement === footer).toBe(true);
    await act(async () => footer.click());
    await pressEscape();
    expect(document.activeElement === footer).toBe(true);
});

it.each(['Import', 'Export'].flatMap(action => entries.slice(1).map(entry => ({ action, entry }))))(
    'ignores a late $action success after access is lost from $entry',
    async ({ action, entry }) => {
        vi.useFakeTimers();
        try {
            const notice = vi.spyOn(notifications, 'notifyProxy');
            await renderDemo();
            await click('EN');
            await click('Revoke access before server reply');
            await openEntry(entry);
            await click('Edit');
            await enter(input(), 'Saved');
            await click('Save', editor());
            await click(action);
            if (action === 'Import') await enter(get('input[type=password]', dialog()), 'synthetic');
            await click(action, dialog());
            expect(dialog().textContent).toContain('Only the DSH owner');
            expect(host.querySelector('input[type=password]')).toBeNull();
            await click('Retry', dialog());
            await act(async () => {
                await vi.advanceTimersByTimeAsync(1600);
            });
            expect(get('[data-profile=studio]').textContent).toContain('Saved');
            expect(host.textContent).toContain('Downloads started: 0');
            expect(calls(action.toLowerCase())).toHaveLength(1);
            expect(notice).not.toHaveBeenCalled();
            await pressEscape();
            expect(document.activeElement === button('Proxy settings', get(byId(entry)))).toBe(true);
        } finally {
            vi.useRealTimers();
        }
    }
);

it.each([ProxyTestId.providerCard('deepseek-account'), ProxyTestId.FooterBar])(
    'recovers the demo draft from %s after leaving the page',
    async entry => {
        await renderDemo();
        await click('Изменить');
        await enter(input(), 'In progress');
        await click('Карточки провайдеров');
        expect(host.querySelector(byId(ProxyTestId.Form))).toBeNull();
        await click('Настройки прокси', get(byId(entry)));
        expect(prompt().textContent).toContain('In progress');
        await click('Остаться', prompt());
        expect(input().value).toBe('In progress');
        await click('Сохранить');
        await act(() => get(byId(TestId.Common.ModalClose)).click());
        await click('Страница плагина');
        expect(get('[data-profile=studio]').textContent).toContain('In progress');
        expect(calls('config')).toHaveLength(1);
    }
);

it('offers a retry for a failed settings load in the demo', async () => {
    await renderDemo();
    await click('EN');
    await click('Default view');
    await click('Settings load failure', document);
    expect(get('[role=alert]').textContent).toContain('Failed to load proxy settings');
    await click('Retry');
    expect(get('[data-profile=studio]').textContent).toContain('Studio EU');
});

it('ignores a delayed demo import when access is revoked during reading and restored before completion', async () => {
    vi.useFakeTimers();
    try {
        await renderDemo();
        await click('EN');
        await click('Default view');
        await click('Revoke access during import', document);
        await click('Edit');
        await enter(input(), 'Saved');
        await click('Save');
        await click('Import');
        expect(get('[role=alert]').textContent).toContain('Only the DSH owner');
        await click('Retry');
        await act(async () => {
            await vi.advanceTimersByTimeAsync(1600);
        });
        expect(get('[data-profile=studio]').textContent).toContain('Saved');
        expect(host.textContent).toContain('3 of 45');
        expect(calls('import')).toHaveLength(0);
    } finally {
        vi.useRealTimers();
    }
});

it.each([
    ['TCP failure', 'Could not connect to the proxy over TCP'],
    ['TLS failure', 'SSL / TLS certificate error'],
    ['Proxy refusal (407)', 'Proxy authentication required (407)']
])('simulates %s once in the demo and preserves the profile draft', async (failure, message) => {
    await renderDemo();
    await click('EN');
    await click('Edit');
    await enter(input(), 'Draft');
    await click(failure);
    await click('Test connection');
    expectHint(editor(), 'alertWarn', message);
    await click('Test connection');
    expect(editor().textContent).toContain('HTTP response: 200');
    expect(editor().querySelector(hintPath)).toBeNull();
    expect(input().value).toBe('Draft');
    await enter(input('input[type=url]'), 'invalid');
    await click('Test connection');
    expect(input('input[type=url]').closest('label')?.textContent).toContain('Enter a valid HTTP or HTTPS test URL.');
    expect(editor().querySelector(hintPath)).toBeNull();
});

it('shows the demo password error inline and the transfer failure in the queue without closing the dialog', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await renderDemo();
    await click('EN');
    await click('Wrong import password');
    await click('Import');
    await enter(get('input[type=password]'), 'synthetic');
    await click('Import', dialog());
    expect(get('input[type=password]').closest('label')?.textContent).toContain('Invalid password');
    expectHint(dialog(), 'alertInfo', 'Encrypted credentials found. You can import just profiles and routes.');
    expect(host.querySelector('aside')).toBeNull();
    await click('Cancel');
    await click('Import or export failure');
    await click('Export');
    expect(dialog().querySelector(hintPath)).toBeNull();
    await click('Export', dialog());
    expect(get('aside').textContent).toContain('Could not export settings. Try again.');
    expect(host.textContent).toContain('Downloads started: 0');
    await click('Export', dialog());
    expect(host.querySelector('[role=dialog]')).toBeNull();
    expect(host.textContent).toContain('Downloads started: 1');
});

it('runs the real demo with synthetic state, one localized notification, width, theme, models and card navigation', async () => {
    const network = vi.fn();
    vi.stubGlobal('fetch', network);
    await renderDemo();
    expect(host.textContent).toContain('3 из 45');
    expect(host.querySelector('input[type=file]')).toBeNull();
    await click('Изменить');
    await enter(input(), 'Example edit');
    await click('780 px');
    expect(get('main').dataset.width).toBe('780');
    await click('360 px');
    await click('Светлая тема');
    await click('EN');
    expect(get('main').dataset.width).toBe('360');
    expect(get('main').dataset.theme).toBe('light');
    expect(input().value).toBe('Example edit');
    const report = vi.spyOn(console, 'error').mockImplementation(() => {});
    await click('No available models');
    expect(host.textContent).toContain('0 of 45');
    expectHint(host, 'alertInfo', 'No selectable models. Turn off the filter to show all providers.');
    await enter(get('input[type=search]'), 'no-such-provider');
    expect(host.textContent).toContain('No providers matching "no-such-provider".');
    expect(host.querySelector(hintPath)).toBeNull();
    await click('Clear search');
    await click('Catalog failure');
    expectHint(host, 'alertWarn', 'Model catalog unavailable. Showing all providers.');
    expect(host.textContent).toContain('45 of 45');
    await click('Refresh catalog');
    expect(host.querySelector(hintPath)).toBeNull();
    expect(host.textContent).toContain('3 of 45');
    expect(host.textContent).not.toContain('Model catalog unavailable');
    expect(input().value).toBe('Example edit');
    expect(report).toHaveBeenCalledOnce();
    report.mockClear();
    await click('Models');
    expect(get('h2', prompt()).textContent).toBe('Unsaved changes');
    expect(document.activeElement === button('Stay', prompt())).toBe(true);
    await act(() => button('Discard', prompt()).focus());
    await click('RU');
    expect(document.activeElement === button('Отбросить', prompt())).toBe(true);
    await click('EN');
    await click('Stay', prompt());
    expect(input().value).toBe('Example edit');
    await click('Save failure');
    await click('Save');
    expect(get('aside').textContent).toContain('Could not save the profile. Your draft is still here.');
    expect(editor().textContent).not.toContain('Could not save the profile.');
    expect(input().value).toBe('Example edit');
    await click('Save');
    expect(host.querySelectorAll('aside[data-queued]')).toHaveLength(1);
    expect(report).toHaveBeenCalledExactlyOnceWith('Proxy Provider: request failed', {
        event: 'proxy_request_failed',
        operation: 'config',
        errorCode: 'write_rejected'
    });
    expect(get('aside').textContent).toContain('Could not save the profile.');
    expect(get('aside').textContent).not.toContain('Example edit');
    await click('RU');
    expect(get('aside').textContent).toContain('Не удалось сохранить профиль. Правки остались в редакторе.');
    await click('Модели');
    expect(host.querySelectorAll(byId(ProxyTestId.Form))).toHaveLength(1);
    expect(get(byId(TestId.Common.ModalBackdrop)).querySelectorAll('aside')).toHaveLength(1);
    await click('Закрыть уведомление', get('aside'));
    expect(host.querySelector('aside')).toBeNull();
    await act(() => get(byId(TestId.Common.ModalClose)).click());
    const gear = button('Настройки прокси', get(byId(ProxyTestId.providerCard('openai-hub'))));
    expect(gear.innerHTML).toBe(renderToStaticMarkup(<OutlineSettingsIcon />));
    await act(() => gear.click());
    expect(get(byId(ProxyTestId.Form)).textContent).toContain('Example edit');
    await act(() => get(byId(TestId.Common.ModalClose)).click());
    await click('Страница плагина');
    expect(host.querySelectorAll(byId(ProxyTestId.Form))).toHaveLength(1);
    expect(network).not.toHaveBeenCalled();
});
