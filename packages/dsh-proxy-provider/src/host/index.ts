import { createHostLogger, createOptionalLogger } from '@kalex/dsh-logger-core';
import { BUILTIN_PROVIDER_ENDPOINTS } from '../shared/constants/endpoints.ts';
import type { KalexProviderProxyConfig } from '../shared/models/ProxyModels.ts';
import { extractHost, resolveProviderHosts, sanitizeHostInput } from '../shared/utils/hostUtils.ts';
import { registerHttpRoutes, type WebServerHostContext } from './api/httpRoutes.ts';
import { normalizeProfile, normalizeProxyConfig, sanitizeConfigForClient } from './services/configNormalizer.ts';
import { checkTcpReachability, dispatchWithUndiciFetch, testProxyConnection } from './services/connectionTest.ts';
import { type ControllerOptions, createProviderProxyController, type ProviderProxyController } from './services/controller.ts';
import {
    decryptAuthSecret,
    decryptWithPassphrase,
    encryptAuthSecret,
    encryptWithPassphrase,
    maskUsername
} from './services/cryptoStore.ts';
import { createProfileDispatcher, DispatcherManager } from './services/profileDispatcher.ts';
import { discoverProviders, type HostDiscoveryContext } from './services/providerDiscovery.ts';
import { compileRoutingTable } from './services/providerRouting.ts';
import { establishSocks5Tunnel } from './services/socks5.ts';

export const name = 'dsh-proxy-provider';

export interface CordisHostPluginContext extends HostDiscoveryContext, WebServerHostContext {
    on?(eventName: string, listener: () => void): void;
    effect?(fn: () => () => void): void;
}

/**
 * Точка входа серверного плагина Cordis для @kalex/dsh-proxy-provider.
 */
export function apply(ctx: CordisHostPluginContext, config: Partial<KalexProviderProxyConfig> = {}): void {
    const controller = createProviderProxyController({
        ctx,
        initialConfig: config
    });
    controller.installFetchInterceptor();
    const logger = createHostLogger(createOptionalLogger(ctx, '@kalex/dsh-proxy-provider'));
    let scheduled = false;
    let disposed = false;
    // describe() сам сообщает об изменениях документов. Читаем снимок после завершения публикации.
    const refresh = () => {
        if (scheduled || disposed) return;
        scheduled = true;
        queueMicrotask(() => {
            if (disposed) return;
            void controller.refreshRouting().catch(() => {
                const message = `[${name}] Routing refresh failed`;
                console.error(message);
                logger.warn(message, { event: 'routing_refresh_failed', operation: 'refresh' });
            });
            scheduled = false;
        });
    };
    ctx.on?.('settings/document-updated', refresh);
    ctx.on?.('llm/adapters-updated', refresh);
    refresh();
    if (typeof ctx.effect === 'function') {
        ctx.effect(() => () => {
            disposed = true;
            controller.dispose().catch(() => {});
        });
    }
    registerHttpRoutes(ctx, controller, () => {
        const message = `[${name}] Connection test request failed`;
        console.error(message);
        logger.error(message, { event: 'connection_test_request_failed', operation: 'test_connection' });
    });
}

export {
    BUILTIN_PROVIDER_ENDPOINTS,
    type ControllerOptions,
    checkTcpReachability,
    compileRoutingTable,
    createProfileDispatcher,
    createProviderProxyController,
    DispatcherManager,
    decryptAuthSecret,
    decryptWithPassphrase,
    discoverProviders,
    dispatchWithUndiciFetch,
    encryptAuthSecret,
    encryptWithPassphrase,
    establishSocks5Tunnel,
    extractHost,
    maskUsername,
    normalizeProfile,
    normalizeProxyConfig,
    type ProviderProxyController,
    resolveProviderHosts,
    sanitizeConfigForClient,
    sanitizeHostInput,
    testProxyConnection
};
