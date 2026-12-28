# Setup and commands

Requires DSH `>=0.4.0-rc.1`. Before upgrading, check the [CLI requirements and upgrade steps](../../../docs/README_EN.md#upgrade-and-rollback).

## From a GitHub release

Use the URL below only if the latest stable GitHub release includes this plugin's `.tgz` archive. Release `1.0.0` has no such archive; install from a [local build](#from-a-local-checkout) instead.

In DSH Desktop, open **Plugins**, select **Add plugin**, and enter `https://github.com/BlindGazer/DSH/releases/latest/download/dsh-logger.tgz` as the source. Click **Install**, then **Enable now**. Restart DSH if prompted. Enabling the plugin does not turn on logging automatically: turn it on separately in [DSH logger settings](Examples_EN.md).

For a CLI-managed profile, use the command below. `web` is an example profile name, not the DSH Desktop profile.

```powershell
dsh plugin --profile web add https://github.com/BlindGazer/DSH/releases/latest/download/dsh-logger.tgz
```

## From a local checkout

Install dependencies and build the package from the checkout root. For local development, also run the tests and checks:

```sh
pnpm install
pnpm --filter @kalex/dsh-logger build
pnpm --filter @kalex/dsh-logger test
pnpm check
```

The package tests read build artifacts, so run `build` before `test`. For a local build, enter the absolute path to the package directory in the same field instead of the archive URL and follow the same steps to enable the plugin. For the CLI, use the command below with the path to your checkout:

```powershell
dsh plugin --profile web add C:\git\DSH\packages\dsh-logger
```

Restart DSH if it still uses the previous version after an update.

## Demo without a profile

After `pnpm install`, run `pnpm demo-logger` from the checkout root and open the [Logger demo](http://127.0.0.1:5184/). The editor uses in-memory sample data. It does not read a profile or create or delete files. Switch the language, theme and panel width. Choose a simulated server response above the plugin page, then perform the action in the editor. Enter a relative path to see a directory error. To see a cleanup warning, choose the cleanup failure scenario and confirm a different absolute path. Refresh the page to reset the sample data.

With a delayed response, edit the path before the check finishes. The new path requires a new preview. If the directory check is unavailable, return to normal mode and retry saving. To test initial loading, open the [read failure demo](http://127.0.0.1:5184/?readError), select the normal response and click **Reload**. In the [long name demo](http://127.0.0.1:5184/?longName), search for the package and expand it at 360 px.

[Settings](Examples_EN.md) | [Русский](Setup.md)
