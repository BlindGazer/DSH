# Security

DSH Credential Store holds OAuth tokens and full ChatGPT account identifiers. The client does not receive them. The [display name and provider ID](Features_EN.md#accounts-and-sign-in) are visible in DSH and stored in plugin settings. Do not enter secrets in these fields. Settings also contain the sign-in method, reference to the stored record, and model and quota-refresh preferences.

When [signing in by link](Examples_EN.md#sign-in-by-link), copy the full redirect URL from the browser's address bar even if the `localhost` page does not load. Paste it only into the Hub sign-in dialog: the URL contains a one-time authorization code. Do not share that URL or tokens in chat, logs, or error reports. Catalog and quota requests use the relevant account credentials on the Host.

The plugin uses DSH's network route. It does not provide a proxy switch or change global `fetch`.
