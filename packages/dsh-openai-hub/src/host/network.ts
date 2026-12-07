import { runWithProviderNetwork } from '../../../dsh-proxy-provider/src/host/services/providerNetwork.ts';
import { ProviderRoute } from '../shared/constants/runtime.ts';

export function withHubNetwork<T>(action: () => T): T {
    return runWithProviderNetwork(ProviderRoute, action);
}

export const hubFetch: typeof fetch = (input, init) => withHubNetwork(() => globalThis.fetch(input, init));
