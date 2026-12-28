# DSH browser review runbook

## Select the target and tool

| Target | Route |
| --- | --- |
| The current DSH Web GUI or Desktop UI | Use the existing session and runtime URL or window. Prefer approved browser tooling connected to that page. Otherwise check `cua.getCapabilities()` and use permitted window accessibility and screenshots; CUA does not provide browser DOM, computed styles or network inspection. If those observations are required and unavailable, report the gap. |
| A standalone demo or mockup | Use the exact requested URL or a standalone local HTML file. For demos use the documented commands in [Development](../../../../docs/README_EN.md#development): `pnpm demo-core`, `pnpm demo-agents-router` or `pnpm demo-openai-hub`. Reuse the correct running demo; obtain approval to start a preview if needed, use a managed job and verify the exact URL printed by that job. |

Never start a replacement DSH server for the current GUI or launch a shell browser to gain access to an authenticated DSH page. Do not reuse a personal browser profile, extract authentication, or bypass denied access. To verify the current GUI after a change, check build and deployment provenance against its runtime URL: plugin HMR needs the rebuilding watcher on the same DSH checkout; other DSH Web changes need rebuilt artifacts and a refresh. A standalone Vite demo is not the DSH shell. Do not mutate the active profile to make a review possible.

## Optional Playwright for isolated demos and mockups

Playwright is not a project or CI requirement. Prefer existing tools. If DOM geometry, computed styles or repeatable actions are needed on an isolated target, look for a usable global `playwright-core` first, then fall back to an existing project package. Run from the repository root:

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
