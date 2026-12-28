import { useState } from 'react';
import { createDemoRemote, type Example, type Scenario } from './remote.ts';

export function useLoggerDemo() {
    const [demo, setDemo] = useState(() => createDemoRemote());
    const [revision, setRevision] = useState(0);
    const [scenario, setScenario] = useState<Scenario>(demo.initial);
    return {
        remote: demo.remote,
        revision,
        scenario,
        restart(example: Example) {
            const next = createDemoRemote(example);
            setDemo(next);
            setScenario(next.initial);
            setRevision(value => value + 1);
        },
        changeScenario(value: Scenario) {
            demo.setScenario(value);
            setScenario(value);
        }
    };
}
