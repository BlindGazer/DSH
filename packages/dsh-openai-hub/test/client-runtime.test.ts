import { describe, expect, it, vi } from 'vitest';
import type { OpenAICodexRemote } from '../src/client/features/settings/openAICodexRuntime.ts';
import { OpenAICodexController } from '../src/client/features/settings/openAICodexRuntime.ts';
import type { OpenAICodexSnapshot } from '../src/shared/remote.ts';

const snapshot: OpenAICodexSnapshot = { accounts: [], status: 'idle', deviceCode: '', verificationUri: '', error: '' };
function remote(value: OpenAICodexSnapshot): OpenAICodexRemote {
    return {
        snapshot: vi.fn(async () => value),
        startLogin: vi.fn(async () => value),
        cancelLogin: vi.fn(async () => value),
        retryLogin: vi.fn(async () => value),
        submitCallbackUrl: vi.fn(async () => value),
        updateAccount: vi.fn(async () => value),
        deleteAccount: vi.fn(async () => value),
        refreshCatalog: vi.fn(async () => value),
        refreshUsage: vi.fn(async () => value),
        saveModels: vi.fn(async () => value),
        consumeReset: vi.fn(async () => value),
        reportUiError: vi.fn(async () => true as const),
        reportUiReady: vi.fn(async () => true as const)
    };
}
describe('OpenAI Hub Client controller', () => {
    it('loads a global account snapshot and notifies subscribers', async () => {
        const api = remote(snapshot),
            controller = new OpenAICodexController(api),
            listener = vi.fn();
        controller.subscribe(listener);
        await controller.load();
        expect(controller.getSnapshot()).toEqual({ status: 'ready', snapshot });
        expect(api.snapshot).toHaveBeenCalledOnce();
        expect(listener).toHaveBeenCalledTimes(2);
    });
    it('announces one loading state when joining an in-flight read after failure', async () => {
        const api = remote(snapshot);
        const controller = new OpenAICodexController(api);
        const states: string[] = [];
        controller.subscribe(() => states.push(controller.getSnapshot().status));
        vi.mocked(api.snapshot).mockRejectedValueOnce(new Error('Offline'));
        await controller.load();
        const chat = controller.load(true);
        await Promise.resolve();
        const settings = controller.load();
        const second = controller.load();
        expect(states).toEqual(['loading', 'error', 'loading']);
        await Promise.all([chat, settings, second]);
        expect(states).toEqual(['loading', 'error', 'loading', 'ready']);
        expect(api.snapshot).toHaveBeenCalledTimes(2);
    });
    it('addresses actions by validated account label', async () => {
        const api = remote(snapshot),
            controller = new OpenAICodexController(api);
        await controller.startLogin('work', 'device-code');
        await controller.startLogin('work', 'device-code', true);
        await controller.updateAccount('work', 'work', true);
        await controller.refreshUsage('work');
        await controller.deleteAccount('work');
        expect(api.startLogin).toHaveBeenNthCalledWith(1, { accountLabel: 'work', authMethod: 'device-code' });
        expect(api.startLogin).toHaveBeenNthCalledWith(2, { accountLabel: 'work', authMethod: 'device-code', reauthenticate: true });
        expect(api.updateAccount).toHaveBeenCalledWith({ accountLabel: 'work', newLabel: 'work', autoRefreshLimits: true });
        expect(api.refreshUsage).toHaveBeenCalledWith({ accountLabel: 'work' });
        expect(api.deleteAccount).toHaveBeenCalledWith({ accountLabel: 'work' });
    });
});
