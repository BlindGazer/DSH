import { useState } from 'react';

export function useCoreControl() {
    const [tab, setTab] = useState('project');
    const [open, setOpen] = useState(false);
    const [name, setName] = useState('Atlas');
    const [enabled, setEnabled] = useState(true);
    return { tab, setTab, open, show: () => setOpen(true), close: () => setOpen(false), name, setName, enabled, setEnabled };
}
