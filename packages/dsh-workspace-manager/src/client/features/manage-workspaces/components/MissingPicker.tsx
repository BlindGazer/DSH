import { useEffect } from 'react';
import type { DirectoryCallbacks } from '../services/directoryPicker.ts';

export function MissingPicker({ onCancel }: Pick<DirectoryCallbacks, 'onCancel'>) {
    useEffect(onCancel, [onCancel]);
    return null;
}
