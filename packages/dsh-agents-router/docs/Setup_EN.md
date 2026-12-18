# Installation and commands

Requires DSH `>=0.3.0-rc.2`. Before upgrading, check the [CLI requirements and upgrade steps](../../../docs/README_EN.md#upgrade-and-rollback). For global settings, open **Plugins** and select the Agents Router card.

## From a GitHub release

Use the URL below only if the latest stable GitHub release includes this plugin's `.tgz` archive. Release `1.0.0` has no such archive; install from a [local build](#from-a-local-checkout) instead.

In DSH Desktop, open **Plugins** > **Add plugin** and enter the source:

```text
https://github.com/BlindGazer/DSH/releases/latest/download/dsh-agents-router.tgz
```

Click **Install**, then **Enable now** once installation finishes. If DSH asks for a restart to activate the plugin, restart the app. See the [DSH Desktop installation guide](../../../docs/README_EN.md#dsh-desktop) for the shared steps.

For a separate CLI profile such as `web`, run:

```powershell
dsh plugin --profile web add https://github.com/BlindGazer/DSH/releases/latest/download/dsh-agents-router.tgz
```

## From a local checkout

First run `pnpm install` and `pnpm build` at the repository root. In DSH Desktop, follow the steps above but enter the absolute path to the `packages/dsh-agents-router` directory instead of the archive URL.

For a separate CLI profile, use the path to your local checkout:

```powershell
dsh plugin --profile web add C:/git/DSH/packages/dsh-agents-router
```

## Development

Run these commands from the package directory:

| Command | Purpose |
| --- | --- |
| `pnpm build` | Build the host and client. |
| `pnpm build:host` / `pnpm build:client` | Build only the host or client. |
| `pnpm test` / `pnpm test:watch` | Run tests once or on file changes. |
| `pnpm verify` | Check release artifacts. |
| `pnpm check` | Build the package, run tests, and check release artifacts. |
