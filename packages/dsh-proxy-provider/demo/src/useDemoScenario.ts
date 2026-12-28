import { useState } from 'react';
import type { createDemoBackend } from './demoBackend.ts';

type Backend = ReturnType<typeof createDemoBackend>;
type Scenario = Parameters<Backend['reset']>[0];

export function useDemoScenario(backend: Backend, modalOpen: false | 'models') {
    const [scenario, setScenario] = useState<Scenario>('normal');
    const [models, setModels] = useState(false);
    if (modalOpen && !models) setModels(true);
    return {
        scenario,
        models,
        showPage: () => setModels(false),
        select(value: Scenario) {
            backend.reset(value);
            setScenario(value);
        }
    };
}
