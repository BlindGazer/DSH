# Features

## Accounts and sign-in

Open **Plugins**, select **OpenAI Codex provider** (`@kalex/dsh-openai-hub`) and open the **Settings** tab. Above the component list, you can add your first account or manage existing accounts. The same controls are available in **Settings** > **Models**. If you switch between these sections in the same DSH tab, you can pick up where you left off. Saved changes appear in both sections.

The add button is hidden while Hub loads the account list. If the list fails to load, select **Retry**. You do not need to sign in again. If the list is empty, select **Add account**.

The same two fields appear when you [add an account](Examples_EN.md#add-an-account) or [rename one](Examples_EN.md#rename-an-account). On a narrow screen, the second field moves below the first. Hover over the info icon beside a label or focus it with Tab to read the hint. Errors and the ID change warning remain visible below the field.

1. **Display name** is optional. If you leave it blank, Hub shows the ID instead. This also applies to existing accounts without a name. Visible names must be unique across Hub. Comparison is case-sensitive and ignores leading and trailing spaces.
2. **Provider ID** is required and must be unique across Hub. Use 1 to 32 characters. Start with a lowercase letter `a-z`, then use only `a-z`, digits `0-9` and hyphens `-`.

If the ID is blank or matches the suggestion for the previous name, it follows the name as you type. Hub trims leading and trailing spaces, lowercases Latin letters and replaces each run of spaces with one hyphen: `Home Office` becomes `home-office`. A different ID, such as `openai-home`, stays unchanged when you edit the name. Clear the ID field to restore the suggestion. If the name cannot produce a valid ID or the suggestion is taken, enter an ID manually.

When adding an account, errors appear below a field after you change it or try to sign in. When renaming an account, Hub checks both fields immediately. You cannot sign in or save changes until you correct all errors. If the server detects a conflict, the form keeps your input. To sign in again using the same method, select **Sign in** on the existing entry to keep its name and settings.

## Account panels

Each panel shows the account name with the ID in muted text below it. If they match or differ only in capitalization, the value appears only once. The account settings and **Available models** titles show the account name without the sign-in method.

When the panel is at least 540 pixels wide, the enabled model count, quotas and controls share a row with the name. On a narrow panel, the figures move below the name while the auto-refresh switch and settings gear stay beside it.

The panel and settings show the remaining quota for each limit the service reports. For example, an account with only an hourly or only a weekly limit has one indicator. Zero means the quota is exhausted. If the service reports no limits, you see "No data" instead of a percentage.

## Combined model catalog

In the `OpenAI Hub` group, each model name takes the form `<account name>/<model name>`. DSH uses the key `<provider ID>/<upstream model ID>` for configuration and routing. See the [two-account example](Examples_EN.md#two-account-model-list).

All accounts share one `openai-hub` route. DSH may show the `openai-hub/` prefix in places such as the subagent list, but it is not part of the model name. For proxy settings, use the shared route rather than an individual account's ID.

### When a new model is released

Select **Refresh models** in the relevant account's settings. If the Codex Models API returns a new ID, Hub adds it without a library update or plugin rebuild. After sign-in, Hub automatically fetches a missing catalog. Quota auto-refresh does not periodically refresh the model list.

For each catalog request, Hub looks up the `latest` version of `@openai/codex` in the public npm registry and sends it as `client_version` to `GET /backend-api/codex/models`. Hub neither installs Codex nor sends account credentials to npm. This is the client version for listing models, not a chat API version. Hub does not hardcode a minimum API version per model.

- **The model is missing.** Check that the catalog refresh succeeded for the right account. If the model specifies a minimum Codex client version, compare it with `latest`. If `latest` is too old, refresh again when a suitable version ships. Do not hardcode a higher number. If refresh succeeded, check whether the model is available to the account.
- **The model is listed but requests fail.** Check the provider message and account access. If the model requires protocol changes, check whether the `pi-ai` adapter supplied by DSH supports them. You may need a compatible DSH or Hub update. Changing `client_version` on the catalog request does not change the chat protocol.

### Why pi-ai versions can differ

Hub uses one library, `@earendil-works/pi-ai`, for two purposes. At runtime, the `providers/openai-codex` provider from the DSH installation handles authentication and requests (compatible range `^1.9.0`). At build time, Hub bundles local catalog data from `providers/openai-codex.models` in version `1.11.0`, not a second transport implementation.

In the DSH `0.3.0-rc.1` installations checked, the Desktop catalog (`1.9.0`) lacked `gpt-6.3-astra`, while the Web catalog (`1.10.0`) included it. Relying on the DSH catalog alone would make the fallback list depend on the installation. Requiring `1.10.0` for transport would exclude a compatible Desktop installation. Installing a separate copy of `pi-ai` with Hub would duplicate the transport and required build approval for `protobufjs` during RC1 testing. The versions can match. You do not need to install a second copy manually.

To update the bundled list or model metadata, choose a `pi-ai` release with the required data, update Hub's `devDependencies` and the lockfile, rebuild Hub and check the catalog without an API response. This does not update the DSH transport.

### How the lists are merged

Hub merges catalogs by ID. Unknown models inherit a Codex metadata template. The API can supply the context window and output token limit for both new and known models. A successful empty response yields the local catalog. If npm or the API fails, the Host records a refresh error and keeps the last available list, or the local catalog if no fetch has succeeded yet.

Each account has its own model list settings. Refresh preserves display names, order, and enabled state for models that remain in the merged catalog. New models are enabled by default, and models no longer in the merged catalog are removed from the list.

Select the gear next to the account and choose **Edit models**. Drag a row by the dots on its left or focus that grip and press the up or down arrow key. Keep at least one model enabled. Correct any errors under the fields and select **Save**. Escape discards changes and returns to account settings.

With Logger enabled, look for `data.operation: saveModels` to trace model settings saves. `started` is followed by `completed` or `failed` even if DSH restarts Hub during the save. A `plugin` event with phase `stopped` is not by itself a failure. During catalog refresh, `response_received` marks the response, not the end of the refresh. New records store UTC time in the top-level `timestamp` field. Older Hub records used `data.timestamp`.

### Model limits

A model listed in the catalog may not be available on your plan. After an update, check the context window, output token limit, and image support. If the selected ID disappears from the combined catalog or you disable the model, select another model in the chat. Hub does not switch to a model with the same name under another account.

For models that accept images, each request allows up to 20 MiB of Base64-encoded images and at most 50 images, counting repeated occurrences in the history. By default, DSH divides the budget across 20 images, allowing up to 768 KiB per image copy before encoding. The catalog can impose stricter limits. If a request exceeds the limits, send fewer or smaller images.

By default, DSH retries the request when the model returns invalid tool arguments (`INVALID_TOOL_ARGUMENTS`). It does not automatically retry a protocol error (`MALFORMED_RESPONSE`) under the default policy.

When a request fails, chat shows the original provider or network message. If the server supplies no description, Hub shows the status, such as `HTTP 502 Bad Gateway`, instead of the response body. For invalid tool arguments, Hub reports the tool name and reason when available, without the arguments themselves. Logger masks recognized secrets only in the log. Check the error text before sharing a screenshot.

## Quota display and refresh

The chat indicator is shown only for the selected OpenAI Hub model and its account, when at least one limit window is available. It is hidden for another provider, a stale selection, or missing data. Missing data does not mean zero remaining quota.

When you open or switch to a chat with a Hub model or change the selected Hub model, Hub checks the accounts and models for changes made in other clients. You do not need to open settings. The chat waits for DSH to confirm model availability before requesting quota data.

Automatic quota refresh is configured per account and enabled by default. Hub checks limits at regular intervals only while the account settings dialog or a chat using a valid model from that account is open. The account list alone does not start polling. The dialog and chat share one request. Closing the last view or turning off auto-refresh cancels any pending background request.

If you enable auto-refresh in the list on a visible page and no limit windows are available, Hub requests them once immediately, even if the credit balance is already known. With the account dialog or a matching chat open, Hub normally polls every five minutes. For the account of the selected chat model, it runs every minute if less than 25% of the applicable quota remains. Window priority for choosing the interval is hourly, then five-hour, then daily. Polling pauses while the DSH page is hidden and runs once when it becomes visible again.

When you select **Refresh models**, one notification names the account and confirms the update or explains the failure. If a background request is already running, the button waits for that result. Seeing the previous or fallback list after a failure does not mean the update succeeded. If sign-in succeeds but the first catalog request fails, one message reports both results.

Background retries and returning to the tab do not trigger notifications. Quota refresh errors appear under **Remaining quota**. Saving the account name, models or auto-refresh setting triggers a notification only if the write fails. Validation errors appear below the fields.

Notifications from Hub and other plugins appear one at a time. **More** cycles through them without deleting any. You can copy or dismiss a message without closing the dialog. The refresh button next to **Remaining quota** requests usage, while the one next to **Edit models** updates the catalog.

Hub stores its cache in the `openai-hub` folder under the DSH home directory (`~/.dsh/openai-hub` by default, or `$DSH_HOME/openai-hub` if configured). It keeps profiles and accounts separate and restores the data on startup. Turning off auto-refresh does not discard it.

- **Limits** remain available even if a new response contains no limit windows.
- **Credits** shows the ordinary balance. A failed request or missing credit information leaves it unchanged. An explicit response that there are no credits clears it.
- **Reset cards** shows a separate count of available resets. It can update even when the quota request fails. If card details are unavailable, Hub keeps the last known count. Opening the section does not request cards. Using one requires the specific card details and your confirmation.

Choose a card from the list and check the account and expiry before confirming. A notification names the account and reports the result. If the result is uncertain, select **Retry same reset**. Hub never retries automatically. In the same tab, it keeps the selected card and request ID even after you rename the entry. You cannot select a different card until the result is known. If you sign in to a different account under the same name, the previous retry is unavailable. A new reset requires separate confirmation.

See the [service outage example](Examples_EN.md#quotas).

## Account removal

Removing an account clears its own Credential Store record, configuration, and models without rewriting conversation history. Removing the last account returns to the initial add-account state.

## Network and structure

The plugin uses DSH's network route and does not configure a proxy itself.

- `src/shared/`: TypeScript account models, Host communication schemas, and localization.
- `src/host/`: Cordis plugin, OAuth, model catalog, quotas, and pi-ai adapter.
- `src/client/`: React settings and quota indicator. Vite builds the package and Vitest runs the tests.

See the [English-language technical reference](Workflow.md) and [manual checks](Setup_EN.md).
