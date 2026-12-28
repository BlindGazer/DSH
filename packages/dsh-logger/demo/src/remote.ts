import { LoggerConfigSchema, type LoggerSettingsRemote, type LoggerSettingsSnapshot } from '../../src/shared/remote.ts';

export const scenarios = ['normal', 'readError', 'saveError', 'conflict', 'previewUnavailable', 'slow', 'cleanup'] as const;
export type Scenario = (typeof scenarios)[number];
export const examples = ['normal', 'longName', 'readError', 'slow'] as const;
export type Example = (typeof examples)[number];

const defaultPath = 'D:\\Projects\\integration-environment\\shared-workspace\\.dsh\\dsh-logger';

export function createDemoRemote(example?: Example) {
    const params = example ? undefined : new URLSearchParams(window.location.search);
    const initial: Scenario = example === 'readError' || params?.has('readError') ? 'readError' : example === 'slow' ? 'slow' : 'normal';
    let scenario: Scenario = initial;
    const packageNames = ['@kalex/dsh-agents-router', '@kalex/dsh-openai-hub', '@kalex/dsh-proxy-provider', '@kalex/dsh-workspace-manager'];
    if (example === 'longName' || params?.has('longName')) packageNames.push(`@example/${'connected-'.repeat(10)}plugin`);
    let saved: LoggerSettingsSnapshot = {
        config: LoggerConfigSchema.parse({ enabled: true, plugins: { '@kalex/dsh-workspace-manager': { enabled: true, level: 'debug' } } }),
        resolvedPath: defaultPath,
        packageNames
    };
    const response = async (): Promise<Scenario> => {
        const mode = scenario;
        if (mode === 'slow') await new Promise<void>(resolve => setTimeout(resolve, 2000));
        return mode;
    };
    const remote: LoggerSettingsRemote = {
        async read() {
            if ((await response()) === 'readError') throw new Error('Demo read failure');
            return saved;
        },
        async previewPath({ path }) {
            if ((await response()) === 'previewUnavailable') throw new Error('Demo preview failed (unavailable)');
            const target = path.trim() || defaultPath;
            if (!/^(?:[a-z]:[\\/]|\/|\\\\)/i.test(target) || /[\\/]restricted(?:[\\/]|$)/i.test(target)) {
                throw new Error('Logger path is unavailable');
            }
            const deleted = target === saved.resolvedPath ? [] : ['@kalex-dsh-agents-router.jsonl', '@kalex-dsh-openai-hub.jsonl'];
            const preserved = ['notes.txt'];
            return { path: target, controlled: deleted.length, unknown: preserved.length, deleted, preserved };
        },
        async save({ config, confirmPathChange, cleanupPaths }) {
            const mode = await response();
            if (mode === 'saveError') throw new Error('Demo save failure');
            if (mode === 'conflict') throw new Error('Logger configuration changed');
            const { path, ...rest } = config;
            const resolvedPath = path?.trim() || defaultPath;
            const changed = resolvedPath !== saved.resolvedPath;
            if (changed && (!confirmPathChange || !cleanupPaths)) throw new Error('Logger path change requires confirmation');
            saved = { ...saved, config: path?.trim() ? { ...rest, path: path.trim() } : rest, resolvedPath };
            return mode === 'cleanup' && changed ? { ...saved, cleanupWarning: 'Demo cleanup failure' } : saved;
        }
    };
    return {
        initial,
        remote,
        setScenario(value: Scenario) {
            scenario = value;
        }
    };
}
