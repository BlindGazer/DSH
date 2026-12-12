# Features

## Accounts and sign-in

Add an account in **Settings** > **Models**. Before signing in, enter a unique label of 1 to 32 characters. Start with a lowercase ASCII letter and use only lowercase ASCII letters, digits, or hyphens for the remaining characters. You can change the label in the account card. You can [sign in by link or device code](Examples_EN.md#add-an-account). If the account is already connected using the same method, use **Sign in** on the existing entry to keep its settings.

## Combined model catalog

OpenAI Hub registers one `openai-hub` route for all accounts under `OpenAI Hub`. Public model IDs use `<label>/<upstream ID>`. For a request, the plugin uses the matching account's credentials and sends the original model ID to the API.

After sign-in and on manual refresh, Hub looks up the latest stable `@openai/codex` version in the public npm registry and uses it to request the account's catalog. No account credentials are sent to npm. If the registry is unavailable, the list is not replaced. Hub merges it with the local `pi-ai` catalog by ID: local models stay in the list, and the API can add models and update metadata for matching models, such as the context window and output token limit. For models not in the local catalog, Hub uses the Codex metadata template and applies the API token limits when supplied. A successful empty API response yields the local catalog, not an empty list. If refresh fails, Hub keeps the last available list, or the local catalog if no fetch has succeeded yet. The Host records a separate refresh error status.

Each account has its own model list settings. Refresh preserves display names, order, and enabled state for models that remain in the merged catalog. New models are enabled by default, and models no longer in the merged catalog are removed from the list. Renaming a label changes public IDs without rewriting history, so you may need to select a model again in an existing conversation.

## Quota display and refresh

The chat indicator is shown only for the selected OpenAI Hub model and its account, when at least one limit window is available. It is hidden for another provider, a stale selection, or missing data. Missing data does not mean zero remaining quota.

Automatic quota refresh is configured per account and enabled by default. If no limit windows are available when auto-refresh is enabled, Hub requests them immediately, even if the credit balance is already known. It then normally polls every five minutes. For the account of the selected chat model, it runs every minute if less than 25% of the applicable quota remains. Window priority for choosing the interval is hourly, then five-hour, then daily. Polling pauses while the DSH page is hidden and runs once when it becomes visible again.

If the first model list request after sign-in or a manual **Refresh models** request fails, Hub shows one notification for that account. Background retries, returning to the tab and quota refreshes do not trigger these notifications. Opening the panel does not replay earlier errors.

Hub stores the latest data separately for each account and restores it on startup. Turning off auto-refresh does not discard it.

- **Limits** remain available even if a new response contains no limit windows.
- **Credits** shows the ordinary balance. A failed request or missing credit information leaves it unchanged. An explicit response that there are no credits clears it.
- **Reset cards** shows a separate count of available resets. It can update even when the quota request fails. If card details are unavailable, Hub keeps the last known count. Opening the section does not request cards. Using one requires the specific card details and your confirmation.

See the [service outage example](Examples_EN.md#quotas).

## Account removal

Removing an account clears its own Credential Store record, configuration, and models without rewriting conversation history. Removing the last account returns to the initial add-account state.

## Network and structure

The plugin uses DSH's network route and does not configure a proxy itself.

- `src/shared/`: TypeScript account models, Host communication schemas, and localization.
- `src/host/`: Cordis plugin, OAuth, model catalog, quotas, and pi-ai adapter.
- `src/client/`: React settings and quota indicator. Vite builds the package and Vitest runs the tests.

See the [English-language technical reference](Workflow.md) and [manual checks](Setup_EN.md).
