import { useState } from 'react';
import { type createDemoBackend, demoFiles, type Failure, samples } from '../../test/fixtures/demoBackend.ts';

type Backend = ReturnType<typeof createDemoBackend>;
type Scenario = Parameters<Backend['reset']>[0];

export function useDemoScenario(backend: Backend, modalOpen: false | 'models') {
    const [scenario, setScenario] = useState<Scenario>('normal');
    const [models, setModels] = useState(false);
    const [failure, setFailure] = useState<Failure>();
    if (modalOpen && !models) setModels(true);
    return {
        scenario,
        files: scenario === 'slow' || scenario === 'revokeImport' ? samples[scenario] : demoFiles,
        failure,
        toggleFailure(key: Failure) {
            const next = key === failure ? undefined : key;
            setFailure(next);
            backend.failNext(next, next && (() => setFailure(undefined)));
        },
        models,
        showCards: () => setModels(true),
        showPage: () => setModels(false),
        select(value: Scenario) {
            backend.reset(value);
            setFailure(undefined);
            setScenario(value);
        }
    };
}
