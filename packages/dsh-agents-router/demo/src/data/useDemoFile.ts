import { useEffect, useState } from 'react';
import { onDemoFileOpen } from './api.ts';

export function useDemoFile() {
    const [path, setPath] = useState('');
    useEffect(() => onDemoFileOpen(setPath), []);
    return { path, close: () => setPath('') };
}
