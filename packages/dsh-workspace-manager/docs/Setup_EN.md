# Installation and commands

Requires DSH `>=0.4.0-rc.1`. Check the [CLI requirements](../../../docs/README_EN.md#upgrade-and-rollback) and [back up your data before starting 0.4](Migration_EN.md). After activation, open **Plugins** and select the Workspace Manager card. Worktree operations require Git on the DSH Host and a repository with at least one commit.

To verify installation, open a workspace menu, not a session menu. **Folder permissions** should follow **Edit workspace**. Managing permissions requires DSH Host owner access. Check **Read-only protection** under **Settings** > **Linked directories**. See the [additional folder example](Examples_EN.md).

## From a GitHub release

Use the URL below only if the latest stable GitHub release includes this plugin's `.tgz` archive. Release `1.0.0` has no such archive; install from a [local build](#from-a-local-checkout) instead.

**DSH Desktop:** open **Plugins** > **Add plugin**, paste `https://github.com/BlindGazer/DSH/releases/latest/download/dsh-workspace-manager.tgz`, select **Install**, then **Enable now**. Restart DSH if prompted. See also the [general instructions](../../../docs/README_EN.md#installation).

**Separate CLI profile** (for example, `web`):

```powershell
dsh plugin --profile web add https://github.com/BlindGazer/DSH/releases/latest/download/dsh-workspace-manager.tgz
```

## From a local checkout

Install dependencies and build the package from the repository root:

```powershell
pnpm install
pnpm --filter @kalex/dsh-workspace-manager build
```

**DSH Desktop:** follow the same steps above, but paste the absolute path to the built package directory into the same field, for example `C:/git/DSH/packages/dsh-workspace-manager`.

**Separate CLI profile:**

```powershell
dsh plugin --profile web add C:/git/DSH/packages/dsh-workspace-manager
```

## Package commands

From the package directory, `pnpm run build` builds Host and Client; `pnpm run build:host` and `pnpm run build:client` build them separately. `pnpm run test` runs tests, `pnpm run typecheck` checks types, and `pnpm run verify` checks the client bundle. `pnpm run check` builds, tests, and verifies the bundle.

From a source checkout, run `pnpm run demo` in the package directory and open [Workspace Manager](http://127.0.0.1:5185/). The demo uses the plugin's own settings, menu contributions and dialogs. The DSH shell, file picker, VS Code, sessions and Git are simulated; nothing is written to your profile or repository. Choose an example before opening the menu. Try long paths, a permissions conflict, a rejected save and a session retry. Switch language, theme or panel width using the top bar. Reload the page to reset the sample data.

Search **Example** for `VS Code`, choose a slow search or launch and select **Open in VS Code**. The response takes 4 seconds. With one file or no files, the simulated launch starts automatically. With two files, select one and click **Open** or cancel. Press `Shift+F8` while waiting, choosing a file or after completion to reconnect only the VS Code dialog. The search and launch counts should not change when you reconnect or switch tabs, languages or themes. If the first attempt fails, dismiss the error and retry the command. Success and cancellation produce no notification.
