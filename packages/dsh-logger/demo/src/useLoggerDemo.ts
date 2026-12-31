import { useState } from 'react';
import { demoSettings } from './demoSettings.ts';
import { createDemoRemote, type Example, type Scenario } from './remote.ts';

function createDemo(pauseSave: () => Promise<void>, example?: Example) {
    const { remote, initial, setScenario } = createDemoRemote(pauseSave, example);
    return { Settings: demoSettings(remote), initial, setScenario };
}

export function useLoggerDemo() {
    const [other, setOther] = useState(() => new URLSearchParams(window.location.search).get('page') === 'other');
    const [resume, setResume] = useState<() => void>();
    const pauseSave = () => new Promise<void>(resolve => setResume(() => resolve));
    const [demo, setDemo] = useState(() => createDemo(pauseSave));
    const [scenario, setScenario] = useState<Scenario>(demo.initial);
    return {
        Settings: demo.Settings,
        other,
        togglePage: () => setOther(value => !value),
        paused: Boolean(resume),
        finishSaving() {
            setResume(undefined);
            resume?.();
        },
        scenario,
        restart(example: Example) {
            const next = createDemo(pauseSave, example);
            setDemo(next);
            setOther(false);
            setScenario(next.initial);
        },
        changeScenario(value: Scenario) {
            demo.setScenario(value);
            setScenario(value);
        }
    };
}
