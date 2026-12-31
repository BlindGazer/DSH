// @vitest-environment jsdom
import type { DshLocalizedSlotProps, DshThemeProps } from '@kalex/dsh-core';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DemoShell } from '../../dsh-core/demo/shared/DemoShell.tsx';
import { InvalidLoggerResponse } from '../src/client/remote.ts';
import { dismissNotifications } from '../test/dismissNotifications.ts';
import { demoSettings } from './src/demoSettings.ts';
import { LoggerDemo } from './src/LoggerDemo.tsx';
import { createDemoRemote } from './src/remote.ts';

const originalUrl = window.location.href;

function button(label: string) {
    const target = [...document.querySelectorAll('button')].find(item => item.textContent === label);
    if (!target) throw new Error(`Missing button: ${label}`);
    return target;
}

describe('Logger registration (demo integration)', () => {
    let root: Root;
    beforeEach(() => {
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
        const host = document.createElement('div');
        document.body.append(host);
        root = createRoot(host);
    });
    afterEach(() => {
        dismissNotifications();
        act(() => root.unmount());
        document.body.replaceChildren();
        window.history.replaceState(null, '', originalUrl);
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('skips summary and foreign pages, then reads once for its own page without a supplied form', async () => {
        const { remote } = createDemoRemote(vi.fn());
        const read = vi.spyOn(remote, 'read');
        const Settings = demoSettings(remote);
        const props: DshLocalizedSlotProps & DshThemeProps = {
            t: key => key,
            useTheme: select => select({ active: { colorScheme: 'dark' } })
        };
        await act(async () => root.render(<Settings {...props} view="summary" />));
        expect(document.querySelector('form')).toBeNull();
        await act(async () => root.render(<Settings {...props} view="page" packageName="@example/other" />));
        expect(document.querySelector('form')).toBeNull();
        expect(read).not.toHaveBeenCalled();

        await act(async () => root.render(<Settings {...props} view="page" />));
        expect(read).toHaveBeenCalledOnce();
        expect(document.querySelectorAll('form')).toHaveLength(1);
    });

    it('unmounts the editor on navigation but keeps it mounted when changing responses and language', async () => {
        window.history.replaceState(null, '', '?page=other&scenario=pathRejected&longName');
        await act(async () => root.render(<DemoShell title="Logger">{props => <LoggerDemo {...props} />}</DemoShell>));
        expect(document.querySelector('header h2')?.textContent).toBe('Agents Router');
        expect(document.querySelector('form')).toBeNull();
        await act(async () => button('Вернуться в Logger').click());
        const form = document.querySelector('[data-slot="plugins.bundle.config"] form');
        const components = document.querySelector('main footer:last-child h3');
        if (!form || !components) throw new Error('Missing Logger form or component list');
        expect(form.compareDocumentPosition(components) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(components.textContent).toBe('Компоненты');
        expect(form.querySelectorAll('article')).toHaveLength(5);

        act(() => form.querySelector<HTMLButtonElement>('[role="switch"]')?.click());
        act(() => button('Отказ пути при записи').click());
        act(() => button('Обычный').click());
        act(() => button('EN').click());
        expect(document.querySelector('form')).toBe(form);
        expect(button('Save').disabled).toBe(false);
        expect(document.querySelector('#logger-scenario')?.textContent).toBe('Normal');

        act(() => button('Other plugin').click());
        expect(form.isConnected).toBe(false);
        expect(document.querySelector('form')).toBeNull();
        expect(document.querySelector('main footer h3')?.textContent).toBe('Components');
        await act(async () => button('Back to Logger').click());
        expect(document.querySelectorAll('form')).toHaveLength(1);
        expect(button('Save').disabled).toBe(true);
    });
});

describe('Logger demo remote', () => {
    it.each([
        ['/logs', 'D:/logs'],
        ['//srv//share/old/../logs', '\\\\srv\\share\\logs']
    ])('resolves %s consistently on preview, save and limit-only edit', async (path, resolvedPath) => {
        const { remote } = createDemoRemote(vi.fn());
        const { config: expectedConfig } = await remote.read();
        const config = { ...expectedConfig, path };
        const preview = await remote.previewPath({ path });
        expect(preview.path).toBe(resolvedPath);
        await expect(
            remote.save({ config, expectedConfig, confirmPathChange: true, cleanupPaths: preview.deleted })
        ).resolves.toMatchObject({ config, resolvedPath });
        await expect(
            remote.save({ config: { ...config, maxFileBytes: 2048 }, expectedConfig: config, confirmPathChange: false })
        ).resolves.toMatchObject({ resolvedPath });
    });

    it.each(['incompleteRead', 'incompleteSave', 'incompletePreview'] as const)('rejects %s without changing saved data', async mode => {
        const { remote, setScenario } = createDemoRemote(vi.fn());
        const before = await remote.read();
        const config = { ...before.config, enabled: !before.config.enabled };
        setScenario(mode);
        const requests = {
            incompleteRead: () => remote.read(),
            incompleteSave: () => remote.save({ config, expectedConfig: before.config, confirmPathChange: false }),
            incompletePreview: () => remote.previewPath({ path: 'D:/logs' })
        };
        await expect(requests[mode]()).rejects.toBeInstanceOf(InvalidLoggerResponse);
        setScenario('normal');
        expect(await remote.read()).toEqual(before);
    });

    it.each(['delayedCleanup', 'delayedFailure'] as const)('keeps the old directory while %s is paused', async mode => {
        const gate = Promise.withResolvers<void>();
        const pauseSave = vi.fn(() => gate.promise);
        const { remote, setScenario } = createDemoRemote(pauseSave);
        const before = await remote.read();
        const config = { ...before.config, path: 'D:/logs' };
        const preview = await remote.previewPath(config);
        setScenario(mode);
        const result = remote.save({ config, expectedConfig: before.config, confirmPathChange: true, cleanupPaths: preview.deleted });
        setScenario('normal');
        expect(await remote.read()).toEqual(before);
        expect(pauseSave).toHaveBeenCalledOnce();
        gate.resolve();
        if (mode === 'delayedFailure') {
            await expect(result).rejects.toThrow('Demo save failure');
            expect(await remote.read()).toEqual(before);
        } else {
            await expect(result).resolves.toMatchObject({ resolvedPath: config.path, cleanupWarning: 'Demo cleanup failure' });
            expect(await remote.read()).toEqual({ ...before, config, resolvedPath: config.path });
        }
    });

    it('can reject a previewed directory at write time and accept it on retry', async () => {
        const { remote, setScenario } = createDemoRemote(vi.fn());
        const before = await remote.read();
        const config = { ...before.config, path: 'D:/logs' };
        setScenario('pathRejected');
        const preview = await remote.previewPath(config);
        const request = { config, expectedConfig: before.config, confirmPathChange: true, cleanupPaths: preview.deleted };
        await expect(remote.save(request)).rejects.toThrow('dsh-logger: save failed (invalid)');
        expect(await remote.read()).toEqual(before);
        setScenario('normal');
        await expect(remote.save(request)).resolves.toEqual({ ...before, config, resolvedPath: config.path });
    });
});
