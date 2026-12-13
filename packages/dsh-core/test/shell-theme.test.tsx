// @vitest-environment jsdom
import { act, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { type DshThemeMode, type DshThemeProps, useEffectiveTheme, withDshTheme } from '../src/index.ts';

const Slot = withDshTheme(function Panel({ preference }: { preference: string }) {
    const theme = useEffectiveTheme(preference);
    return <div className="dsh-core-root" data-theme={theme} />;
});

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

it('uses the live shell scheme without probing the DOM or remounting the slot', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const host = document.createElement('div');
    const root = createRoot(host);
    const observe = vi.spyOn(MutationObserver.prototype, 'observe');
    const computed = vi.spyOn(window, 'getComputedStyle');
    const listeners = new Set<() => void>();
    let scheme: DshThemeMode = 'light';
    const subscribe = (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
    };
    const shell: DshThemeProps = {
        useTheme: select => useSyncExternalStore(subscribe, () => select({ active: { colorScheme: scheme } }))
    };
    try {
        await act(() => root.render(<Slot {...shell} preference="auto" />));
        const panel = host.firstElementChild;
        expect(panel?.getAttribute('data-theme')).toBe('light');
        expect(listeners.size).toBe(1);
        scheme = 'dark';
        await act(() => {
            for (const listener of listeners) listener();
        });
        expect(panel?.getAttribute('data-theme')).toBe('dark');
        await act(() => root.render(<Slot {...shell} preference="light" />));
        expect(panel?.getAttribute('data-theme')).toBe('light');
        await act(() => root.render(<Slot {...shell} preference="auto" />));
        expect(host.firstElementChild).toBe(panel);
        expect(panel?.getAttribute('data-theme')).toBe('dark');
        expect(observe).not.toHaveBeenCalled();
        expect(computed).not.toHaveBeenCalled();
    } finally {
        await act(() => root.unmount());
    }
    expect(listeners.size).toBe(0);
});
