import { absoluteDirectory } from '../../src/client/matchesLoggerDirectory.ts';
import { createLoggerRemote } from '../../src/client/remote.ts';
import { LoggerConfigSchema, type LoggerSettingsSnapshot } from '../../src/shared/remote.ts';

export const scenarios = [
    'normal',
    'readError',
    'saveError',
    'conflict',
    'previewUnavailable',
    'pathRejected',
    'delayedCleanup',
    'delayedFailure',
    'incompleteRead',
    'incompleteSave',
    'incompletePreview',
    'differentPreview',
    'delayedPathRejected',
    'slow',
    'cleanup'
] as const;
export type Scenario = (typeof scenarios)[number];
export const examples = ['normal', 'longName', 'readError', 'slow', 'unc'] as const;
export type Example = (typeof examples)[number];

function demoDirectory(path: string | undefined, root: string, defaultPath: string) {
    const value = path?.trim();
    if (!value) return defaultPath;
    const target = absoluteDirectory(value, true, root);
    if (!target || /\/restricted(?:\/|$)/i.test(target)) throw new Error('Logger path is unavailable');
    return target.startsWith('//') ? target.replaceAll('/', '\\') : target;
}

export function createDemoRemote(pauseSave: () => Promise<void>, example?: Example) {
    const params = example ? undefined : new URLSearchParams(window.location.search);
    const network = example === 'unc' || params?.has('unc');
    const root = network ? '//server/share/' : 'D:/';
    const defaultPath = network
        ? '\\\\server\\share\\profile\\dsh-logger'
        : 'D:\\Projects\\integration-environment\\shared-workspace\\.dsh\\dsh-logger';
    const requested = params?.has('readError') ? 'readError' : (example ?? params?.get('scenario'));
    const initial = scenarios.find(value => value === requested) ?? 'normal';
    let scenario: Scenario = initial;
    const packageNames = ['@kalex/dsh-agents-router', '@kalex/dsh-openai-hub', '@kalex/dsh-proxy-provider', '@kalex/dsh-workspace-manager'];
    if (example === 'longName' || params?.has('longName')) packageNames.push(`@example/${'connected-'.repeat(10)}plugin`);
    let saved: LoggerSettingsSnapshot = {
        config: LoggerConfigSchema.parse({
            enabled: true,
            level: 'warn',
            plugins: { '@kalex/dsh-workspace-manager': { enabled: true, level: 'debug' } }
        }),
        resolvedPath: defaultPath,
        packageNames
    };
    const response = async (): Promise<Scenario> => {
        const mode = scenario;
        if (mode === 'slow') await new Promise<void>(resolve => setTimeout(resolve, 2000));
        return mode;
    };
    const incomplete = () => ({ ok: true as const, value: { ...saved, resolvedPath: '' } });
    const remote = createLoggerRemote({
        async read() {
            const mode = await response();
            if (mode === 'readError') throw new Error('Demo read failure');
            return mode === 'incompleteRead' ? incomplete() : { ok: true, value: saved };
        },
        async previewPath({ path }) {
            const mode = await response();
            if (mode === 'previewUnavailable') throw new Error('Demo preview failed (unavailable)');
            const target = demoDirectory(path, root, defaultPath);
            const deleted = target === saved.resolvedPath ? [] : ['@kalex-dsh-agents-router.jsonl', '@kalex-dsh-openai-hub.jsonl'];
            const preserved = mode === 'incompletePreview' ? [] : ['notes.txt'];
            return {
                ok: true,
                value: {
                    path: mode === 'differentPreview' ? 'C:/other' : target,
                    controlled: deleted.length,
                    unknown: 1,
                    deleted,
                    preserved
                }
            };
        },
        async save({ config, confirmPathChange, cleanupPaths }) {
            const mode = await response();
            if (mode === 'delayedFailure') await pauseSave();
            if (mode === 'saveError' || mode === 'delayedFailure') throw new Error('Demo save failure');
            if (mode === 'conflict') throw new Error('Logger configuration changed');
            if (mode === 'incompleteSave') return incomplete();
            const { path, ...rest } = config;
            const resolvedPath = demoDirectory(path, root, defaultPath);
            const changed = resolvedPath !== saved.resolvedPath;
            if (changed && (!confirmPathChange || !cleanupPaths)) throw new Error('Logger path change requires confirmation');
            if (mode === 'delayedPathRejected') await pauseSave();
            if (mode === 'pathRejected' || mode === 'delayedPathRejected') throw new Error('dsh-logger: save failed (invalid)');
            // До завершения записи повторное чтение должно возвращать прежний каталог.
            if (changed && mode === 'delayedCleanup') await pauseSave();
            saved = { ...saved, config: path?.trim() ? { ...rest, path: path.trim() } : rest, resolvedPath };
            const warning = changed && (mode === 'cleanup' || mode === 'delayedCleanup');
            return { ok: true, value: warning ? { ...saved, cleanupWarning: 'Demo cleanup failure' } : saved };
        }
    });
    return {
        initial,
        remote,
        setScenario(value: Scenario) {
            scenario = value;
        }
    };
}
