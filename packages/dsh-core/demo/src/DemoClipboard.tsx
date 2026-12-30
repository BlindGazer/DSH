import { Checkbox, type DshLocaleCode } from '../../src/index.ts';
import styles from './notificationDemo.module.scss';
import { demoCopy } from './notificationSamples.ts';
import type { useDemoClipboard } from './useDemoClipboard.ts';

interface DemoClipboardProps {
    readonly locale: DshLocaleCode;
    readonly state: ReturnType<typeof useDemoClipboard>;
}

export function DemoClipboard({ locale, state }: DemoClipboardProps) {
    const copy = demoCopy[locale];
    return (
        <div className={styles.clipboard}>
            <label htmlFor="demo-deny-clipboard">
                <Checkbox id="demo-deny-clipboard" checked={state.deny} onChange={state.setDeny} />
                {copy.deny}
            </label>
            <label htmlFor="demo-delay-clipboard">
                <Checkbox id="demo-delay-clipboard" checked={state.delayed} onChange={state.setDelayed} />
                {copy.delay}
            </label>
            <span>
                {copy.writes}: {state.requests}
            </span>
            <span>
                {copy.clipboard}: <output>{state.clipboard}</output>
            </span>
        </div>
    );
}
