// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { DirectoryPicker, type DirectoryPickerProps } from '../src/client/features/manage-workspaces/components/DirectoryPicker.tsx';
import { createDirectoryPicker } from '../src/client/features/manage-workspaces/services/directoryPicker.ts';

afterEach(cleanup);

function setup() {
    const picker = createDirectoryPicker();
    const renderFactorySlot = vi.fn<DirectoryPickerProps['renderFactorySlot']>(() => <div>Chooser</div>);
    const view = render(<DirectoryPicker picker={picker} renderFactorySlot={renderFactorySlot} />);
    function open() {
        let result: Promise<string | undefined> | undefined;
        act(() => {
            result = picker.pick();
        });
        const call = renderFactorySlot.mock.lastCall;
        if (!call || !result) throw new Error('Missing directory request');
        return { result, name: call[0], props: call[1] };
    }
    return { picker, open, renderFactorySlot, view };
}

it.each(['/host/project one', 'D:\\projects\\native'])('uses the unified DSH factory and returns the original host path %s', async path => {
    const { open, renderFactorySlot } = setup();
    expect(renderFactorySlot).not.toHaveBeenCalled();

    const { result, name, props } = open();
    expect(name).toBe('directory.browser');
    expect(props).toMatchObject({ open: true, busy: false });
    expect(screen.getByText('Chooser')).toBeTruthy();
    act(() => props.onPicked(path));

    await expect(result).resolves.toBe(path);
    expect(screen.queryByText('Chooser')).toBeNull();
});

it('discards a late selection from a cancelled request after reopening', async () => {
    const { open } = setup();
    const first = open();
    act(first.props.onCancel);
    await expect(first.result).resolves.toBeUndefined();

    const next = open();
    act(() => first.props.onPicked('/stale'));
    expect(screen.getByText('Chooser')).toBeTruthy();
    act(() => next.props.onPicked('/fresh'));
    await expect(next.result).resolves.toBe('/fresh');
});

it('cancels the request when the factory is withdrawn', async () => {
    const { picker, open, view } = setup();
    const { result } = open();
    view.rerender(<DirectoryPicker picker={picker} renderFactorySlot={(_name, _props, options) => options.fallback} />);
    await expect(result).resolves.toBeUndefined();
    expect(screen.queryByText('Chooser')).toBeNull();
});

it('settles without a path when DSH has no picker factory', async () => {
    const picker = createDirectoryPicker();
    const result = picker.pick();
    render(<DirectoryPicker picker={picker} renderFactorySlot={(_name, _props, options) => options.fallback} />);
    await expect(result).resolves.toBeUndefined();
});

it('propagates the chooser error without blocking the next request', async () => {
    const { open } = setup();
    const { result, props } = open();
    act(() => props.onError('Access denied'));
    await expect(result).rejects.toThrow('Access denied');
    const retry = open();
    act(retry.props.onCancel);
    await expect(retry.result).resolves.toBeUndefined();
});

it('does not share a path across callers or wait for a native response after disposal', async () => {
    const { open, picker } = setup();
    const { result, props } = open();
    await expect(picker.pick()).resolves.toBeUndefined();
    act(picker.dispose);
    act(() => props.onPicked('/stale'));
    await expect(result).resolves.toBeUndefined();
    await expect(picker.pick()).resolves.toBeUndefined();
    expect(screen.queryByText('Chooser')).toBeNull();
});
