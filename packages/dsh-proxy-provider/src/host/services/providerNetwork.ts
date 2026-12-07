import { AsyncLocalStorage } from 'node:async_hooks';

// Оба бандла работают в одном процессе, но имеют разные экземпляры этого модуля.
const networkKey = Symbol.for('@kalex/dsh/provider-network/v1');
const host: typeof globalThis & { [networkKey]?: AsyncLocalStorage<string> } = globalThis;

export function runWithProviderNetwork<T>(providerId: string, action: () => T): T {
    host[networkKey] ??= new AsyncLocalStorage<string>();
    return host[networkKey].run(providerId, action);
}

export function currentNetworkProvider(): string | undefined {
    return host[networkKey]?.getStore();
}
