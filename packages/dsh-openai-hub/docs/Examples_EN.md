# Examples in DSH

## Two-account model list

The `home` account has the ID `openai-home`, and `work` has the ID `openai-work`. If both have access to `gpt-6.3-astra` under the name `Astra`, the same model has two distinct keys:

| Name in the OpenAI Hub group | Key in DSH settings and routing |
| --- | --- |
| `home/Astra` | `openai-home/gpt-6.3-astra` |
| `work/Astra` | `openai-work/gpt-6.3-astra` |

For the first key, Hub uses the `home` account's credentials. The API request specifies the original model ID `gpt-6.3-astra` without the account prefix.

## Add an account

1. Open **Settings** > **Models** and select **Add account**. If you have more than one account, the button includes the count in parentheses, for example **Add account (2)**. With one or no accounts, there is no count.
2. Enter a **Display name**, such as `home`. In **Provider ID**, replace the suggested `home` with `openai-home` or keep the suggestion if it suits you. See [name and ID rules](Features_EN.md#accounts-and-sign-in).
3. Choose a sign-in method: [sign in by link](#sign-in-by-link) or [device code](#device-code).

### Sign in by link

1. Select **Sign in by link**, click **Sign in with ChatGPT**, then **Open verification page**. Sign in to ChatGPT and approve access in the browser.
2. After the redirect, copy the full address from the address bar even if the `localhost` page does not load.
3. Paste it only into **Paste the full redirect URL** in the Hub dialog and click **Complete sign-in**. Wait for the connection confirmation.

### Device code

1. Select **Device code** and click **Sign in with ChatGPT**.
2. Click **Open verification page** or scan the QR code. Sign in to ChatGPT and enter the code shown in the Hub dialog. This method also works with a remote Host.
3. Keep the Hub dialog open. Sign-in completes automatically after verification on the page; no redirect URL is needed.

## Rename an account

1. In **Settings** > **Models**, click the gear on the [account panel](Features_EN.md#account-panels) and select **Rename**. A separate **Rename account** dialog opens.
2. Edit the name and check the ID. To preserve model links, keep the original ID. For example, renaming `home` to `personal` while keeping `openai-home` leaves the key `openai-home/gpt-6.3-astra` unchanged.
3. If the ID changes, even automatically, a warning appears below the field. **Changing the ID changes every model key for this account.** Old links in conversation history are not rewritten and stop working. The account keeps its credential reference.
4. Click **Save** to return to the same account's settings. After changing the ID, select the models again in affected conversations and update saved links. To return without changes, click **Cancel**, close the dialog or press `Esc`.

## Edit and refresh the model list

In **Settings** > **Models**, click the gear next to the account and select **Edit models**.

1. Enter a name such as `Astra`. Clear the field and save to restore `gpt-6.3-astra`. Your model selection stays the same.
2. Names must be unique within the account, including disabled models. Comparison is case-sensitive and ignores leading and trailing spaces. Correct the highlighted fields. Existing duplicates remain editable, but the picker shows the original names until you fix them.
3. Drag the handle on the left or focus it and press Up or Down to reorder rows. Press Tab to move between fields. The list scrolls independently of the buttons.
4. Keep at least one model enabled. Click **Save** to apply your changes or **Cancel** to discard them.

**Refresh models** updates only this account's catalog.

On a successful refresh, API models supplement the local catalog. If the API succeeds but returns an empty list, only the local catalog remains. If refresh fails, the last available list stays in use, or the local catalog if there has not been a successful fetch. See [Combined model catalog](Features_EN.md#combined-model-catalog).

## Quotas

Select an OpenAI Hub model in chat. The quota indicator appears when at least one limit window is available for its account. If no data is available yet, click **Refresh usage** in that account's settings. Missing data or a missing indicator does not mean zero remaining quota and does not by itself indicate a model selection problem. [Auto-refresh](Features_EN.md#quota-display-and-refresh) is enabled by default and can be configured per account.

For example, suppose you had 7 ordinary credits and 2 available resets before a service outage. After a confirmed reset, the card service reports 1 remaining reset but the quota request fails. Hub shows the previous balance of 7 and the new reset count of 1. The count survives a restart, but you may need to click **Refresh usage** to see individual cards. A count of 0 means no resets remain. If Hub has never received a count, it reports that the data is unavailable.

If an account has an available card under **Reset cards**, you can click **Reset limit**. Before confirming, note that this may consume a reset card for the entire ChatGPT account and cannot be undone. Click **Confirm reset** only if you accept that. If the result is uncertain, select **Retry same reset** rather than starting a new request.

See [Installation and verification](Setup_EN.md) for setup and manual checks.
