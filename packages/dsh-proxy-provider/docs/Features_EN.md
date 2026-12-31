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

After saving, check the updated profile in the list. After assigning a proxy, check the provider row. Connection test results appear in the editor.

If the server did not confirm a change, it may still have taken effect. Check the profiles and routes after the refresh. Do not repeat an import without checking: it replaces the current settings. The password dialog closes if the reply is lost to prevent accidental resubmission.

Before deleting an assigned profile, review the providers in the confirmation dialog. If the assignments change, check the updated list. A notification shows how many assignments were removed. Another provider's profile may still apply to a shared host. If the server did not confirm deletion, check whether the profile is still in the refreshed list.

Under **Profiles**, select **Export**. The file omits usernames and passwords by default. To transfer them, include encrypted credentials and set a password. Check your browser's downloads to see whether the download started.

[Back up your settings](Examples_EN.md#transfer-settings-between-storage-locations) before importing. Select **Import** and choose a JSON file. If a protected file omits credentials it claims to contain or mixes credential formats, Proxy rejects it before asking for a password. Create a fresh export and select it. For a protected file, enter the password or select **Skip credentials**. A notification shows the number of profiles imported.

**Skip credentials** skips usernames and passwords from the file. If a profile with the same ID already has saved credentials and authentication stays enabled, Proxy continues using those credentials. Check the proxy address before importing. For a new profile marked **Credentials missing**, enter the username and password before connecting.

## Stack and structure

- `src/shared/`: TypeScript models, constants, helpers, and localization. The interface follows the DSH language.
- `src/host/`: Cordis plugin, undici routing, storage, and connection tests.
- `src/client/`: React UI for profiles and bindings. Vite builds the package and Vitest runs the tests.
