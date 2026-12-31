import type { RemoteResult } from '@deepseek-ai/dsh-typert-protocol';
import {
    LoggerPathPreviewSchema,
    type LoggerSettingsRemote,
    type LoggerSettingsSnapshot,
    LoggerSettingsSnapshotSchema
} from '../shared/remote.ts';

export type LoggerWireRemote = {
    [Method in keyof LoggerSettingsRemote]: (
        ...args: Parameters<LoggerSettingsRemote[Method]>
    ) => Promise<RemoteResult<Awaited<ReturnType<LoggerSettingsRemote[Method]>>>>;
};

export class InvalidLoggerResponse extends Error {}

function snapshot(result: RemoteResult<LoggerSettingsSnapshot>): LoggerSettingsSnapshot {
    if (result.ok !== true) throw result.error;
    const parsed = LoggerSettingsSnapshotSchema.safeParse(result.value);
    if (!parsed.success) throw new InvalidLoggerResponse('Incomplete logger settings');
    return parsed.data;
}

export function createLoggerRemote(wire: LoggerWireRemote): LoggerSettingsRemote {
    return {
        read: async () => snapshot(await wire.read()),
        save: async request => snapshot(await wire.save(request)),
        previewPath: async request => {
            const result = await wire.previewPath(request);
            if (result.ok !== true) throw result.error;
            const preview = LoggerPathPreviewSchema.safeParse(result.value);
            if (!preview.success) throw new InvalidLoggerResponse('Incomplete logger directory preview');
            return preview.data;
        }
    };
}
