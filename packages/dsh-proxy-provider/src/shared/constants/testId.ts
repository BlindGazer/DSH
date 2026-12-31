/**
 * Тестовые идентификаторы компонентов плагина проксирования.
 */
export const ProxyTestId = {
    providerCard: (providerId: string): string => `proxy-card-${providerId}`,
    FooterBar: 'proxy-footer-bar',
    SettingsModal: 'proxy-settings-modal',
    Form: 'proxy-settings-form',
    Routes: 'proxy-routes',
    Editor: 'proxy-editor',
    DraftPrompt: 'proxy-draft-prompt'
} as const;
