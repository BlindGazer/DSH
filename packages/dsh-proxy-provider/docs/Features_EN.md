# Features

## Routing

**In use only** shows providers with selectable models in the DSH catalog, independently of request history and assigned proxies. Turn off the filter to see all providers. Search by name, ID or host always covers the entire list. Clearing search restores the previous filter. If the catalog is unavailable, the list shows all providers with a warning. Route changes apply immediately. Filtering has no effect on conflicts or the active profile.

In DSH settings, select a proxy profile for a detected model provider or leave it on a direct connection. For requests with neither a provider tag nor their own network dispatcher, the plugin looks for an exact destination route (host and port) first, then for the hostname without the port. If neither route matches, Proxy does not assign a proxy.

Different ports on the same host can use different routes. A conflict occurs when providers use the same address key (the same host and port or the same hostname without a port) but have different connection settings. The plugin reports the conflict and applies the first assigned proxy profile for that key, including when one provider selected **Direct (No proxy)**.

Proxy checks `deepseek-account`, `deepseek-official`, and `google` first, then other providers in the order it first detected them. Reordering cards does not change the active route. Detection order may change after a restart or after you re-enable the plugin. If custom providers share an address, check the conflict notice for the active profile.

### OpenAI Hub

OpenAI Hub does not require Proxy. If both plugins are enabled, Proxy selects a profile for Hub requests only from the separate `openai-hub` binding in the **OpenAI Hub** row, regardless of destination. That binding does not create a hostname route. If no binding exists, Proxy does not fall back to another provider's hostname route; if the assigned proxy is unavailable, it does not retry directly. The browser uses its own network settings.

## Profiles and connection tests

A profile has a name, protocol (HTTP, HTTPS, or SOCKS5), host, port (1–65535), and optional username and password. Leave both credential fields blank to keep saved values. Entering either value replaces both. Keep **Verify TLS certificates** enabled (`ignoreSslErrors: false`); see [Security](Security_EN.md). The test URL is shared across profiles and changes on save. The connection test reports TCP and HTTP results, latency or the reason for failure. It does not change routes.

The plugin page and Models dialog share one draft. Before leaving, switching profiles or importing, choose **Save**, **Discard** or **Stay** for an edited profile. If saving fails, the action stops and your edits remain. Losing access clears the draft.

If the profile was saved but the updated settings could not be loaded, select **Retry**. Once the settings load, the requested action resumes without saving again. **Cancel** stops only the next action and leaves the saved profile intact.

Credentials are omitted from exports by default. To transfer them, select the option to include credentials and set an encryption password. When importing that file, enter the password or skip credentials.

## Stack and structure

- `src/shared/`: TypeScript models, constants, helpers, and localization. The interface follows the DSH language.
- `src/host/`: Cordis plugin, undici routing, storage, and connection tests.
- `src/client/`: React UI for profiles and bindings. Vite builds the package and Vitest runs the tests.
