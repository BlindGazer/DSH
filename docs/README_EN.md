# Plugins and libraries for DeepSeek Harness

[![DSH >=0.4.0-rc.1](https://img.shields.io/badge/DSH-%3E%3D0.4.0--rc.1-4B32C3)](https://github.com/deepseek-ai/deepseek-harness) [![TypeScript 7](https://img.shields.io/badge/TypeScript-7-3178C6)](https://www.typescriptlang.org/) [![React ^19.3.1](https://img.shields.io/badge/React-%5E19.3.1-61DAFB)](https://react.dev/) [![Vite 8](https://img.shields.io/badge/Vite-8-D97706)](https://vite.dev/) [![license ISC](https://img.shields.io/badge/license-ISC-568814)](../LICENSE.md)

[Русский](../README.md)

The plugins require DeepSeek Harness (DSH) `0.4.0-rc.1` or later.

## Packages

| Package | What it does |
| --- | --- |
| [@kalex/dsh-agents-router](../packages/dsh-agents-router/docs/README_EN.md) | Selects project rules by path and configured conditions. Skills can be invoked through DSH; keywords are hints. |
| [@kalex/dsh-proxy-provider](../packages/dsh-proxy-provider/docs/README_EN.md) | Configures an HTTP, HTTPS, or SOCKS5 proxy per model provider and tests the connection. |
| [@kalex/dsh-workspace-manager](../packages/dsh-workspace-manager/docs/README_EN.md) | Links additional directories to a workspace, with optional read-only access. Creates, opens, and removes Git worktrees. |
| [@kalex/dsh-openai-hub](../packages/dsh-openai-hub/docs/README_EN.md) | Connects ChatGPT accounts to use Codex models, controls which models are listed, and shows account limits. |
| [@kalex/dsh-logger](../packages/dsh-logger/docs/README_EN.md) | Configures and collects logs from plugins that use `dsh-logger-core`. |
| [@kalex/dsh-core](../packages/dsh-core/docs/README_EN.md) | Library of React components, themes, and localization utilities. |
| [@kalex/dsh-logger-core](../packages/dsh-logger-core/docs/README_EN.md) | Logging types and adapters. |

## Installation

### Upgrade and rollback

When setting `DSH_HOME` for the first time, use an absolute path. Keep its exact value during upgrades. If it is `~` or starts with `~/` or `~\`, also start DSH from the same working directory: Workspace Manager, Proxy Provider and Agents Router may look for data relative to it. Back up both locations before changing the path. Verify read-only links before allowing writes.

If your proxy requires authentication, [export the credentials with a password](../packages/dsh-proxy-provider/docs/Examples_EN.md) before stopping DSH. The encryption key is stored [outside the profile](../packages/dsh-proxy-provider/docs/Security_EN.md). Without it, a copy of the settings alone cannot restore the username and password.

1. Stop DSH. Back up the profile and plugin data, and record your DSH and package versions. The CLI requires Node.js `^24.22.3 || >=26.13.1`. Desktop includes its own runtime.
2. Upgrade DSH to `0.4.0-rc.1` or later. If you stay on an older DSH version, keep the previous compatible releases instead of using `latest`. Do not bypass version checks.
3. Install compatible archives in the same profile using the CLI, or start Web or Desktop and open **Plugins**. Reusing the same URL or path may return `already-installed`. Use the archive URL from a specific release or a different path to the new archive. Restarting alone does not update the package.
4. Restart DSH. On **Plugins**, check plugin versions and status. Check Workspace Manager, Proxy Provider, Logger and the global Agents Router settings on their plugin pages. To check project rules, open a session in that project and select **Router** > **Log and Project** > **Current project settings**. In **Settings** > **Models**, check OpenAI Hub and proxy selection. Logger settings are available only on the plugin page.

To roll back, stop DSH and restore the previous DSH and plugin versions together with the original profile and data backup. Do not open an upgraded store with an older DSH unless backward compatibility is confirmed.

### DSH Desktop

In DSH Desktop, open **Plugins** > **Add plugin**. In **Package name or address**, paste the archive URL for the plugin you want.

The `latest` URLs point to the [latest stable release](https://github.com/BlindGazer/DSH/releases/latest), not the current branch. Check compatibility with your DSH version before installing.

![Adding a plugin in DSH Desktop](https://github.com/user-attachments/assets/fe3f5650-f18e-43dc-a613-dc05d3b38c5a)

```text
https://github.com/BlindGazer/DSH/releases/latest/download/dsh-agents-router.tgz
https://github.com/BlindGazer/DSH/releases/latest/download/dsh-proxy-provider.tgz
https://github.com/BlindGazer/DSH/releases/latest/download/dsh-workspace-manager.tgz
https://github.com/BlindGazer/DSH/releases/latest/download/dsh-openai-hub.tgz
https://github.com/BlindGazer/DSH/releases/latest/download/dsh-logger.tgz
```

Select **Install**. When installation finishes, select **Enable now**. If DSH asks you to restart to apply the change, restart the app.

To install from a local checkout, first run `pnpm install` and `pnpm build` from the repository root. In the same **Package name or address** field, enter the absolute path to the package directory instead of the archive URL, for example `C:\git\DSH\packages\dsh-proxy-provider`. Select **Install**, then **Enable now**. If DSH asks you to restart, restart the app.

When you install from a directory, the plugin keeps the version from its `package.json`. This local build version can match a release number even when the code differs. To identify the build you tested, record the commit SHA and note any uncommitted changes.

### CLI

For a separate CLI-managed profile, use `dsh plugin`. In this example, `web` is the profile name:

```powershell
dsh plugin --profile web add 'https://github.com/BlindGazer/DSH/releases/latest/download/dsh-proxy-provider.tgz'
```

The Desktop app manages the `desktop` profile; do not pass it to `dsh plugin`.

### Versions from GitHub

The first two URLs show how to install Agents Router from the latest stable release (`latest`) or a specific release (`1.1.2`). The next two illustrate Agents Router and OpenAI Hub previews from `feature/DSH-0.4.0`. Check **Assets** for the archive you need. `latest` excludes previews and does not automatically update an installed plugin.

```text
https://github.com/BlindGazer/DSH/releases/latest/download/dsh-agents-router.tgz
https://github.com/BlindGazer/DSH/releases/download/1.1.2/dsh-agents-router.tgz
https://github.com/BlindGazer/DSH/releases/download/dsh-0.4.0/dsh-agents-router.tgz
https://github.com/BlindGazer/DSH/releases/download/dsh-0.4.0/dsh-openai-hub.tgz
```

Copy the archive URL from **Assets** and paste it into **Package name or address**. For previews, wait for successful publication on [GitHub Releases](https://github.com/BlindGazer/DSH/releases): not every check produces a release.

The tag `dsh-0.4.0` comes from the branch name. A new commit can keep both the URL and the version, for example `1.1.3-dsh-0.4.0`. Check the tagged commit on GitHub before downloading and the version on **Plugins** after installation. Downloads may be temporarily unavailable during replacement.

Libraries are available under **Assets** in the stable release. Add them to a project, not to DSH.

## Development

[Project lifecycle](Lifecycle_EN.md) covers branch selection, checks, GitHub Actions mockups, publication and cleanup. See the [versioning guide](Versioning_EN.md) for package preparation, release notes and recovery.

Record bugs and ideas for future changes in the [project backlog](../openspec/backlog/README.md) (in Russian).

Use Node.js `26.x` and pnpm `12.x` to match CI builds. Running DSH from the CLI requires Node.js `^24.22.3 || >=26.13.1`. Desktop includes its own runtime.

Run these commands from the repository root:

| Command | Purpose |
| --- | --- |
| `pnpm install` | Install dependencies. |
| `pnpm build` | Build the packages. |
| `pnpm demo-core` | Start the Core demo (default port: 5180). |
| `pnpm demo-agents-router` | Start the Agents Router demo (default port: 5181). |
| `pnpm demo-openai-hub` | Start the OpenAI Hub demo (default port: 5182). |
| `pnpm demo-proxy-provider` | Start the Proxy Provider demo (default port: 5183). |
| `pnpm demo-logger` | Start the Logger demo (default port: 5184). |
| `pnpm demo-workspace-manager` | Start the Workspace Manager demo (default port: 5185). |
| `pnpm test` | Run tests. |
| `pnpm test:watch` | Rerun tests when files change. |
| `pnpm typecheck` | Check types. |
| `pnpm check` | Check types, file encoding, and lint rules. |
| `pnpm fix` | Format code and apply automatic fixes. |
| `pnpm verify` | Check the contents and layout of release artifacts. |
| `pnpm verify:code-sharing` | Check shared modules and dependencies in package builds. |

Demos are for local verification. `pnpm check` and `pnpm test` include demos locally but skip them in CI. Package builds do not require demos.

Packages use TypeScript source within the repository. Only the libraries `dsh-core` and `dsh-logger-core` publish `.d.ts` declarations for external projects. Install the other packages as DSH plugins rather than importing them as libraries.

Each package README links to instructions and examples in Russian and English. See the [documentation standard](DOCUMENTATION_SPEC.md).
