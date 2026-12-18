import assert from 'node:assert/strict';
import type { DshLocalizedSlotProps, DshThemeProps } from '@kalex/dsh-core';
import type { DshLocalizedSlotRegistrationOptions } from '@kalex/dsh-core/models/DshLocalization.ts';
import type { FunctionComponent } from 'react';

export interface ClientRegistration {
    readonly id: string;
    readonly factory: (resolveModule: (id: string) => object) => { inject: readonly string[]; apply: (context: object) => void };
}

interface DetailActionProps extends DshThemeProps {
    readonly subject: { kind: 'bundle' | 'row'; pkg: { name: string } };
}

export interface SlotRegistration {
    readonly options: DshLocalizedSlotRegistrationOptions;
    readonly component: FunctionComponent<DetailActionProps | (DshLocalizedSlotProps & DshThemeProps)>;
}

export function assertDetailAction(action: SlotRegistration['component'] | undefined): asserts action is SlotRegistration['component'] {
    assert.equal(typeof action, 'function');
}

export function createReleaseChecks() {
    const failures: string[] = [];
    async function check<Result>(label: string, run: () => Result) {
        try {
            await run();
            console.log(`OK ${label}`);
        } catch (error) {
            // Ошибка из контекста vm не обязана проходить instanceof Error.
            const message = typeof error === 'object' && error !== null && 'message' in error ? error.message : undefined;
            failures.push(`${label}: ${message}`);
        }
    }
    return { check, failures };
}
