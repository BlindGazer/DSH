# DSH browser review runbook

## Check browser tools first

Check the current agent's tools, including on-demand catalogs. MCP support, a connected Playwright server and a working browser are three different checks.

- **MCP supported:** look for Playwright browser actions such as `browser_navigate`, `browser_snapshot` and `browser_evaluate` under the actual server name (for example `mcp__Playwright__browser_navigate`). Load on-demand tools if needed. An empty resource list is not a tool check. Prefer this integration for supported targets. If a connected server fails, report the specific failure rather than recommending a reinstall.
- **MCP supported but Playwright missing:** tell the user about [Playwright MCP](https://github.com/microsoft/playwright-mcp), check whether `@playwright/mcp` is already installed, and give the [local setup](#local-playwright-mcp-setup) adapted to their client and OS. Do not install or change the profile yourself. If setup is declined, use only permitted alternatives.
- **No MCP support:** skip MCP setup and follow the target table and direct Playwright instructions below.

For background-only review, confirm `--headless` and `--isolated` or equivalent settings before opening a page. Never take over a desktop, existing tabs or a personal profile. On a fresh isolated blank page, verify the browser, viewport and required actions before a large run. A connection test only proves tool discovery. If no permitted route works, report the missing coverage.

## Select the target

| Target | Route |
| --- | --- |
| The current DSH Web GUI or Desktop UI | Use the existing session and runtime URL or window. Prefer approved browser tooling connected to that page. An isolated MCP browser does not inherit the session. Only if desktop control is allowed, load the computer-use skill before checking `cua.getCapabilities()` and using permitted window accessibility and screenshots. CUA does not provide browser DOM, computed styles or network inspection. Report any required observations that are unavailable. |
| A plugin or Core demo | Reuse the correct running demo or select its `pnpm demo-*` command from [Development](../../../../docs/README_EN.md#development). Verify the loaded components and revision. |
| A standalone mockup | Use its exact preview URL or, where permitted, the local HTML file. A demo is not the approved mockup. Playwright MCP blocks `file://` by default. Do not grant unrestricted file access. If no existing URL serves the artifact, propose a loopback preview of only its public directory. For an OpenSpec change, replace `<change-id>` in `pnpm exec vite preview --outDir openspec/changes/<change-id>/mockups --host 127.0.0.1` and run from the repository root. Never serve the entire change directory. |

Get approval before starting any demo or preview. Use a managed job, verify its printed URL and the actual page, and stop only the jobs you started. Never serve the repository root. Do not use `--open` for background checks.

Never start a replacement DSH server for the current GUI or launch a shell browser to gain access to an authenticated DSH page. Do not reuse a personal browser profile, extract authentication, or bypass denied access. To verify the current GUI after a change, check build and deployment provenance against its runtime URL: plugin HMR needs the rebuilding watcher on the same DSH checkout; other DSH Web changes need rebuilt artifacts and a refresh. A standalone Vite demo is not the DSH shell. Do not mutate the active profile to make a review possible.

## Local Playwright MCP setup

Give instructions for the user's actual client, OS, available browser and paths. The MCP server is separate from `playwright-core`. For the global setup, ask the user to run `npm install -g @playwright/mcp` only if missing. Check the Node.js requirement in the official instructions. Resolve the Node executable with `node -p "process.execPath"` and the global package directory with `npm root -g` (`npm.cmd` in Windows PowerShell). Verify the server entry exists before configuring it.

In DSH Desktop with Connectors enabled, use Plugins > Connectors > + > Add MCP server > Local command. In other clients use the equivalent local `stdio` form. Do not configure a second entry if one exists.

| Field | Value |
| --- | --- |
| Name | `playwright` or the existing server name |
| Command | Absolute Node executable path, not the script or a shell command line |
| Arguments, one per row in order | `<npm root -g>/@playwright/mcp/cli.js`, `--browser`, `msedge`, `--headless`, `--isolated`, `--viewport-size`, `1440x900` |

Replace the first argument with the resolved absolute path and `msedge` with `chrome` if using installed Chrome. Explain that a local command runs with the user's permissions. Have the user save, confirm the trusted command and test the connection. Recheck the agent's tool list. Do not request credentials, a browser extension or a debugging port.

## Direct Playwright for isolated demos and mockups

Playwright is not a project or CI requirement. Use this fallback only when direct browser launches are permitted by the environment and the user. If DOM geometry, computed styles or repeatable actions are needed on an isolated target, look for a usable global `playwright-core` first, then fall back to an existing project package. Run from the repository root:

```powershell
$globalRoot = npm.cmd root -g
if ($LASTEXITCODE -ne 0) { $globalRoot = '' }
node -e "const path = require('node:path'); const root = process.argv[1]; const local = ['playwright-core', 'playwright', '@playwright/test']; for (const candidate of path.isAbsolute(root || '') ? [path.join(root, 'playwright-core'), ...local] : local) { try { const entry = require.resolve(candidate); if (typeof require(entry).chromium?.launch === 'function') { console.log(entry); break; } } catch {} }" $globalRoot
```

- Load the library from the printed absolute entry path, including from scenarios stored in the owned run directory. Do not set `NODE_PATH`, install packages, add project dependencies, run an auto-installing `npx` command, or download browsers during a review. Use installed Edge (`channel: 'msedge'`) or Chrome (`channel: 'chrome'`). If no usable path is printed or no supported browser is available, use the available window tools or report the limitation.
- Use a fresh browser and `browser.newContext()` with synthetic data and a controlled viewport and locale. For HTML files construct the URL with `pathToFileURL`; if HTTP is needed, serve only the intended public content after approval. Register diagnostics before navigation, bound navigation and locator timeouts, wait for an explicit visible locator and `document.fonts.ready`, not a sleep or `networkidle`. Inspect relevant `getBoundingClientRect()`, `getComputedStyle()`, `scrollWidth` and `clientWidth` and take only needed screenshots. Do not use a headless session result as proof of native Desktop behavior.

Inside the TypeScript scenario, start with this layout probe. Replace `readySelector` with a locator for the actual ready panel and use its observed dimensions when choosing follow-up widths:

```ts
await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 20_000 });
const panel = page.locator(readySelector);
await panel.waitFor({ state: 'visible', timeout: 7_000 });
await page.evaluate(() => document.fonts.ready.then(() => true));
const layout = await panel.evaluate(element => ({
    width: element.getBoundingClientRect().width,
    overflowX: element.scrollWidth - element.clientWidth,
    gap: getComputedStyle(element).gap
}));
```

An overflow measurement alone is not a defect: inspect clipping, intentional scroll regions and neighboring controls. A screenshot path, if needed, must be inside the owned run directory below.

## Temporary files and cleanup

If browser review needs to write files or launch an isolated browser, create one owned run under `.temp/tests/` using `createTemporary('tests')` in [temporary.ts](../../../../scripts/temporary.ts). Use its absolute `path` for temporary TypeScript scripts, snapshots, browser profile data and logs. Before launching any test child process, set `TEMP`, `TMP` and `TMPDIR` to that path in its environment; never change permanent machine settings or move data into the system temp directory. Do not store network bodies, authorization headers, personal data or real profile state.

In `finally`, close only the context and browser you created, stop and collect only your own managed jobs, and verify the resolved absolute path is the owned run before calling its `remove()`. Check that it is gone. If cleanup fails, report the actual remaining path and reason. Retain only explicitly requested, sanitized deliverables outside the run and do not link deleted evidence.
