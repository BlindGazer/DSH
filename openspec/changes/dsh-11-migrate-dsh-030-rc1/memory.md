# Session Memory: dsh-11-migrate-dsh-030-rc1

## 1. Initial Command and Goal
- **User Command:** /openspec-propose migration of repository packages from DSH 0.2.2-rc.5 to 0.3.0-rc.1 based on the release and actual API use.
- **Goal:** Approved via `/openspec-apply-change dsh-11-migrate-dsh-030-rc1`. Migrate five plugins and two libraries without changing the owner profile or publishing packages.

## 2. Clarifications and Decisions
- **Q:** Minimum DSH version for the five plugins? -> **A:** 0.3.0-rc.1, no dual support.
- **Q:** Keep automatic instruction reads or deny and suggest a second read? -> **A:** Preserve automatic reads with DSH permission checks. The owner clarified that Router issues must not delay the six other packages. Fix Router defects separately.
- **Q:** Amend existing tasks or add tasks? -> **A:** Amend existing tasks and keep IDs.
- **Decision:** Poll Hub quotas only while the account modal or a chat using its active Hub model is open. Persistent polling without either is a bug, even though the current test expects it. Release all polling resources when the last consumer leaves.
- **Decision:** Use current local files, including uncommitted changes. No revision or hash preconditions.
- **Decision:** Installed Desktop is 0.2.2-rc.5. Use the tagged release guides and published RC1 contracts, not live services, as target evidence.

- **Decision:** Use the published CLI manifest for Node, Cordis and Schemastery. A root `ctx.tools.execute` cannot call program-only `read` in PTC. A public nested path remains unproven. Check actual reads separately from context assembly.

## 3. Progress and Completed Tasks
- `[x] 1.1`: Windows x64, npm CLI 0.3.0-rc.1 under ignored artifacts/dsh11. Node 24.22.3 and 26.13.1 both reported RC1 and booted the Web template with DSH_HOME set to artifacts/dsh11/home, profile dsh11, no Desktop environment. Loader announced readiness; anonymous GET returned 401 on both. Processes stopped. No UI claim. No new branch, so no release note reset.

- `[x] 2.1`: Five engines updated; clean frozen install and repo install passed with pnpm 12.16.1. All 32 DSH packages resolve to RC1, Cordis 4.2.0, Schemastery 3.20.0, React and DOM 19.3.1. verify:code-sharing passed including emitted Hub peer imports. pnpm fix ran check: lint passed; Hub TS2561 on requestImageMaxBytes is pending 6.1. Router's old React assertion belongs to 3.1.

- `[x] 2.2`: All four release jobs pin Node 26.13.1. Hub engine matches CLI, updated RU/EN developer and Hub instructions. Both CLI baselines verified in 1.1. Release tests: 49 passed.

- `[x] 2.3`: Unified dry-run and packing checks for RC1 manifests, YAML entries, library declarations and release files. 25 policy tests, build, dry-run and independent checks of seven extracted archives passed (artifacts/dsh11/pack-2uoTdp). No install claim. pnpm fix formatted the graph assertion; same pending 6.1 type failure.

- `[x] 2.4`: Updated RU/EN compatibility, upgrade/rollback and settings paths. Checked CLI add syntax in RC1, package scripts, plugin manager labels and detail rendering against client slot registrations. Installed UI verification remains in integration tasks.

- `[x] 3.1`: React 19 compiler enabled. Plugin bundles include only React's production compiler helper, Core leaves the public subpath external. Build, graph guards, 3 demo builds and 10 bundle tests passed. Headless Edge ran RC1 bootInjections, client-modules and ui-react chunks with all five built clients (artifacts/dsh11/browser/loader.ts); all factories resolved and shared one React 19.3.1 object. Not an installed profile UI check. pnpm fix/check still reports only the 6.1 Hub field.

- `[x] 3.2`: Checked RC1 locale, slots, renderer and owner contracts. Direct locale/client imports reproduce six TS2307 errors with runtime dependencies only. Core's narrowed public surface passed strict external tsc with skipLibCheck=false from a fresh tarball (artifacts/dsh11-clean/consumer/core.ts). Fixed missing slot owners and renderer dependencies. 19 tests passed including EN/RU/EN without new registrations. Workspace test logs config GET failures in jsdom; investigate during 5.3. Repository check still fails only on 6.1.

- `[x] 3.3`: All five clients select active.colorScheme via Core. Explicit Router settings override it. Workspace editor avoids autofocus on mobile. 48 focused tests, Proxy and Router release checks, all builds and four strict TSX examples against packed Core passed. Edge gallery (artifacts/dsh11/browser/gallery.ts) switched light/dark/light and reflowed at 360px without horizontal overflow. Lint clean, check still fails on Hub 6.1 only.

- `[x] 3.4`: Five client bundles register one matching stylesheet each, with no second Core copy in the factory. Frozen install, all builds, 12 source graphs, release checks for Proxy/Router/Workspace and 164 tests passed. Edge RC1 profile.ts verified four non-Router packages from staged archives via UI disable/enable and reload, normal and isolated, native sibling unchanged. Checked list and factory roots, palette changes and Hub tooltip with a mock account in loader.ts. Workspace jsdom config requests are stubbed. Check fails only on 6.1. Repeat with Router at integration; this was not the package-manager install in 8.1.

- `[x] 5.1`: Workspace preflights all patch paths using RC1 parsePatch, LocalFileSystem or ExecHostFiles. Host-only read-only links block remote writes when the provider lacks a mapping. Frozen install, Workspace build, types and lint passed. 121 Workspace tests passed, then 22 focused guard cases with real WorkingDirectoryService and local files, simulated session projections and remote transport. Verified final moves both ways leave files intact and recovery rechecks the original directory. Repository check still fails on Hub 6.1.

- `[x] 5.2`: All four single-file tools share patch resolution. addir tools retain the session root without prompt injection. WM-01/02 reproduced then fixed: merge saved links without discarding temporary ones; recheck actual RC1 write/edit/delete intents after cwd recovery. Repository fix/check, Workspace build, verify and 143 tests passed. Native RC1 tools.execute with real tool-fs, local fs and synthetic session accepted a normal write and blocked write, edit, patch move and delete after recovery without partial writes.

- `[x] 5.3`: Owner chose native Rename plus a separate Edit (Изменить). Register only on workspace, no DOM patch. Use workspaces.list for fresh targets and the RC1 directory.browser factory for both pickers (uiWorkspace.pickDirectory is native-only). 134 Workspace tests passed including stale access, inspection cancellation, session creation and navigation retry; types, build and bundle passed. Edge workspace.ts in isolated RC1 confirmed the old right-click discrepancy, then both menu actions once via right-click, ellipsis and Shift+F10, Edit via Enter, Web pick/cancel and both settings after reload. Scoped run also passed right-click, picker and settings. Real Git/session lifecycle remains in 5.4. Repository fix/check still fails only on Hub 6.1.

- `[x] 5.4`: Replaced addir Web prefix and wildcard CORS with six owner-only Connection routes. Build, bundle, lint, Workspace types and 137 tests passed, including a nested document base path. Real RC1 Connection plus built plugin (connection-proof.ts): 13 method/path pairs, anonymous 401 and guest 403 before any handler, owner reached each once, 404 after disposal. Edge RC1 worktree.ts: anonymous replay of prepare left no branch/tree, anonymous replace 401, owner config/list/replace 200. Distinct session and clean Git checkout survived archive and cancelled deletion. One explicit removal kept the branch and primary intact. Documented native cleanup. Desktop/profile matrix remains in 8.1. Hub type error remains for 6.1.

- `[x] 6.1`: Hub delegates synchronous pricing by upstream ID, leaves maxImageBytes unset for catalog limits, uses divisor 20. RC1 Pi verified two distinct refs, repeated occurrences, omitted/text-only pricing, 400003 base64 cap, exact 20 MiB fit, 21st overflow and 51 small images, safe errors with offload count. Public RC1 readRequestImageFile resized a generated PNG to 640x320 (116939 bytes, 155920 base64) without changing source and rejected a 3-byte limit. Repository fix/check passed; 58 Hub host tests, test types and build passed.

- `[x] 6.2`: Local SSE fixture with real Codex/Pi exposed degraded replay due to composite source IDs. Project the exact same account/model to its upstream ID without mutating history. Verified original tool IDs, foreign-account isolation, result replay, final text/usage, abort, invalid JSON, distinct sanitized finishes and stale model rejection. RC1 retry plugin (hub-retry.ts): retries invalid arguments up to five times, not protocol errors. RU/EN limits updated. Repository fix/check, Hub build and all 246 Hub tests passed.

- `[x] 6.3`: Packed Hub in a private RC1 Web profile (hub63.ts), real Remote/credentials/configEditor with synthetic OAuth/catalog and local-only transport. Cancel, two logins, refused credential write, configuration rollback on deletion, recovery, removal and unchanged survivor after restart passed. Checked logs and public responses for fixture leaks. Added regression cases for failed creation in both stores. Repository fix/check and 109 focused tests passed, including sanitized UI diagnostics.
- `[x] 6.4`: No startup quota owner. Account modal and routable session dock share a visible-page timer per account. RC1 directory and slot names unchanged. Fake clocks cover selection, visibility, account isolation, cancellation and teardown. Real RC1 Gateway in hub63.ts propagated cancellation to both pending GETs and retained prior data. Manual owners survive; started OAuth rotation finishes safely. Repository fix/check, Hub build and 260 tests passed.

## 4. Current State and Open Tasks
- **Status:** in-progress
- **Open Tasks:**
  - `[ ] 1.2`: Defer the Router-only read proof until the other six packages are verified.
  - `[ ] 4.1`, `[ ] 4.2`, `[ ] 4.3`, `[ ] 4.4`, `[ ] 4.5`: Router delegation, patch preflight, prompt history, agent lifecycle and desktopFiles.
  - `[ ] 7.1`, `[ ] 7.2`, `[ ] 7.3`, `[ ] 7.4`: Proxy discovery, routing, Logger settings and standalone Logger Core.
  - `[ ] 8.1`, `[ ] 8.2`, `[ ] 8.3`, `[ ] 8.4`: Packaged installs, upgrade and rollback, full checks and final review.

## 5. Next Step for Resuming Agent
- Paused for session restart, 17/31 complete. Independent review reported, WM-01/02 addressed. Resume with HUB-01/02: accounts-runtime.ts must use hubFetch for browser OAuth after proxy lifecycle changes. In openAICodexRuntime.ts reconcile logout, disabled refresh, expiry and missing rows without overwriting newer edits or restarting idle polling. Keep openai-hub routing plugin-wide, not domain-based.
- Remaining review: PKG-01 enforce dsh.client.platform web in release-content-policy.ts and negative fixtures. DOC-01/02 explain same-spec reinstall and Logger component settings in both languages. Uncommitted 7.1 discovery and UI work must be preserved. PR-01 retain legacy deepseek binding only without independent route or explicit official binding; PR-02 stabilize shared-host priority across directory replacements. Rerun stale reply test and fix isolated proxy71.ts navigation timeout before claiming UI proof.
- Put artifacts/dsh11/node_modules/node-win-x64/bin first on PATH. Use isolated profiles only. Preserve unrelated staged changes. Finish 7 and six-package checks in 8 before Router 1.2, section 4 and integrated verification. No publish or owner profile changes.
