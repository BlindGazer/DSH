import { useState } from 'react';
import { createDemoRemote, type Scenario } from './remote.ts';

export function useLoggerDemo() {
    const [demo] = useState(createDemoRemote);
    const [scenario, setScenario] = useState<Scenario>(demo.initial);
    return {
        remote: demo.remote,
        scenario,
        changeScenario(value: Scenario) {
            demo.setScenario(value);
            setScenario(value);
        }
    };
}
