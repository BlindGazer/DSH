import { createHostLogger, createOptionalLogger } from '@kalex/dsh-logger-core';
import { BUILTIN_PROVIDER_ENDPOINTS } from '../shared/constants/endpoints.ts';
import type { KalexProviderProxyConfig } from '../shared/models/ProxyModels.ts';
import { extractHost, resolveProviderHosts, sanitizeHostInput } from '../shared/utils/hostUtils.ts';
import { compileRoutingTable } from '../shared/utils/providerRouting.ts';
import { type ConnectionHostContext, registerHttpRoutes } from './api/httpRoutes.ts';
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
import { establishSocks5Tunnel } from './services/socks5.ts';

export const name = 'dsh-proxy-provider';

export interface CordisHostPluginContext extends HostDiscoveryContext, ConnectionHostContext {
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
            return controller.dispose();
        });
    }
    registerHttpRoutes(ctx, controller, action => {
        const message = `[${name}] Proxy request failed: ${action}`;
        console.error(message);
        logger.error(message, { event: 'proxy_request_failed', operation: action });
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
