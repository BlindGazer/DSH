# Installation and verification

Requires DSH `>=0.4.0-rc.1` and a ChatGPT account with Codex access. The CLI requires Node.js `^24.22.3 || >=26.13.1`. Desktop includes its own runtime. See [upgrade and rollback](../../../docs/README_EN.md#upgrade-and-rollback).

## From a GitHub release

Use the URL below only if the latest stable GitHub release includes this plugin's `.tgz` archive. Release `1.0.0` has no such archive; install from a [local build](#from-a-local-checkout) instead.

In DSH Desktop, open **Plugins** > **Add plugin**, enter `https://github.com/BlindGazer/DSH/releases/latest/download/dsh-openai-hub.tgz`, select **Install**, then **Enable now**. Restart DSH if prompted. See the [general Desktop installation instructions](../../../docs/README_EN.md#dsh-desktop).

For a separate CLI profile (for example, `web`):

```powershell
dsh plugin --profile web add https://github.com/BlindGazer/DSH/releases/latest/download/dsh-openai-hub.tgz
```

## From a local checkout

Build the package from the repository root:

```powershell
pnpm install
pnpm --filter @kalex/dsh-openai-hub build
```

For Desktop, open **Plugins** > **Add plugin**, enter the built package's absolute path in the same field instead of the archive URL, select **Install**, then **Enable now**. Restart DSH if prompted.

For a separate CLI profile, use the path to your local checkout:

```powershell
dsh plugin --profile web add C:/git/DSH/packages/dsh-openai-hub
```

## Manual checks

1. Open **Plugins** > **OpenAI Codex provider** > **Settings**. Above Components, [add two accounts](Examples_EN.md#add-an-account): `home` with ID `openai-home` and `work` with ID `work`. Go to **Settings** > **Models**. Check that the button reads **Add account (2)**. The first panel shows the ID below the name; the second shows `work` only once. Each panel opens its own model list. Other plugins' pages should not show these settings.
2. Use **Refresh models** in account settings. If refresh fails, the last available list stays in use; before the first successful fetch, the local catalog is used.
3. Verify that automatic quota refresh is enabled for new accounts. Select an OpenAI Hub model in chat and expect the indicator once at least one limit window is available for its account. If needed, click **Refresh usage** in account settings. The indicator may be absent while there is no data: this does not mean zero remaining quota or a model selection error.
4. Open the [rename dialog](Examples_EN.md#rename-an-account) for `home`. Change the ID and check for the warning. Click **Cancel**: the name and ID should stay the same. Then change only the name and save. Verify that the [model keys](Features_EN.md#combined-model-catalog) have not changed.
5. Narrow the models panel in both light and dark themes. Usage should move below the name without hiding the switch or gear. If an account only has a weekly limit, there should be no gap or zero for the missing five-hour limit.
6. In a short window, open **Edit models**. Reach the last field by scrolling and again using `Tab`. Enter the first model's name. Both fields should show errors below them, the buttons should stay in place and **Save** should be disabled. Switch the DSH language: the errors should change language without losing your input. Test cancellation, then correct the duplicate and save. You cannot disable the last enabled model.
7. Restore the account name `home` and give the model `gpt-6.3-astra` the display name `Astra`. Check that the picker shows `home/Astra`. After you clear the name and save, expect `home/gpt-6.3-astra`. The selection key stays `openai-home/gpt-6.3-astra` in both cases.
8. With test accounts only, remove one account and check that the other account's catalog remains available and the **Add account** button no longer shows a count. The button should still be available after you remove the last account.

Check that changes made in Models appear on the plugin page and vice versa, including after reopening and restarting. Use DSH manually to verify real sign-in. Automated tests do not require real tokens.

To check without DSH, run `pnpm demo-openai-hub` from the repository root. In the [demo](../demo/README.md#openai-hub-demo), expand "Navigation and requests". Press Alt+P in the rename or model editor: the other section should retain your draft. After saving, select "Restart client". Unlike a data reset, this keeps the demo service's saved records.

To check reopening, press Alt+K in the Home deletion dialog. Replace Home and open the other section with a delay. The old confirmation is unavailable while checking and after a rejected snapshot request. Select "Retry": Replacement should remain in the list with zero write attempts.

## Package commands

From the package directory, `pnpm run build` builds the plugin; `pnpm run build:host`, `pnpm run build:client`, and `pnpm run build:remote` build its parts separately. `pnpm run test` runs tests and `pnpm run verify` checks artifacts. `pnpm run check` builds, tests, and verifies artifacts.
