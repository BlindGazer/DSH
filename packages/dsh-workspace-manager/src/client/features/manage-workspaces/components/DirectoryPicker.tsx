import { Fragment, type ReactNode, useSyncExternalStore } from 'react';
import type { createDirectoryPicker, DirectoryCallbacks } from '../services/directoryPicker.ts';
import { MissingPicker } from './MissingPicker.tsx';

interface DirectoryFlowProps extends DirectoryCallbacks {
    readonly open: boolean;
    readonly busy: boolean;
}

export interface DirectoryPickerProps {
    readonly picker: ReturnType<typeof createDirectoryPicker>;
    readonly renderFactorySlot: (name: 'directory.browser', props: DirectoryFlowProps, options: { fallback: ReactNode }) => ReactNode;
}

export function DirectoryPicker({ picker, renderFactorySlot }: DirectoryPickerProps) {
    const request = useSyncExternalStore(picker.subscribe, picker.getSnapshot);
    if (!request) return null;
    const { id, onPicked, onCancel, onError } = request;
    return (
        <Fragment key={id}>
            {renderFactorySlot(
                'directory.browser',
                { open: true, busy: false, onPicked, onCancel, onError },
                { fallback: <MissingPicker onCancel={onCancel} /> }
            )}
        </Fragment>
    );
}
