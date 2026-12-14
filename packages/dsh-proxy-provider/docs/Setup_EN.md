# Installation and commands

Requires DSH `>=0.3.0-rc.1`. Before upgrading, check the [CLI requirements and upgrade steps](../../../docs/README_EN.md#upgrade-and-rollback). After activation, open **Settings** > **Models**. Select a proxy profile on the provider card. To create or edit a profile, click the gear on the card or choose **Proxy settings** at the bottom of the models list. The same button is available under **Plugins** > **Model Provider Proxy**.

Bindings follow the provider ID, not the display name, position in the list, or API key. `deepseek` and `deepseek-official` have separate bindings. If they share an address, the [shared address rule](Features_EN.md#routing) applies.

## From a GitHub release

Use the URL below only if the latest stable GitHub release includes this plugin's `.tgz` archive. Release `1.0.0` has no such archive; install from a [local build](#from-a-local-checkout) instead.

In DSH Desktop, open **Plugins** > **Add plugin**, paste `https://github.com/BlindGazer/DSH/releases/latest/download/dsh-proxy-provider.tgz`, then select **Install** > **Enable now**. Restart the app if DSH prompts you to. See the [repository README](../../../docs/README_EN.md) for shared installation instructions.

For a separate CLI profile (for example, `web`):

```powershell
dsh plugin --profile web add https://github.com/BlindGazer/DSH/releases/latest/download/dsh-proxy-provider.tgz
```

## From a local checkout

Install dependencies and build the package from the repository root:

```powershell
pnpm install
pnpm --filter @kalex/dsh-proxy-provider build
```

In DSH Desktop, open **Plugins** > **Add plugin**, enter the path to the built package in the same source field, for example `C:/git/DSH/packages/dsh-proxy-provider`, then select **Install** > **Enable now**. Restart the app if DSH prompts you to.

For a separate CLI profile:

```powershell
dsh plugin --profile web add C:/git/DSH/packages/dsh-proxy-provider
```

## Package commands

From the package directory, `pnpm run build` builds Host and Client; `pnpm run build:host` and `pnpm run build:client` build them separately. `pnpm run test` runs tests, `pnpm run test:watch` watches for changes, and `pnpm run verify` checks artifacts. `pnpm run check` builds, tests, and verifies artifacts.
