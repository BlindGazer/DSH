# Session Memory: dsh-13-improve-plugin-settings-ux

## 1. Initial Command and Goal
- **User Command:** Record missed DSH-13 issues, check for other gaps, show before/after icons for approval and explain how to prevent premature acceptance.
- **Goal:** Reconcile settings entry points, Workspace actions and visual evidence with the owner's report. Resume DSH-13 at 5.1, present the verified interactive scenes at 5.3 and wait for explicit approval before implementing product changes.

## 2. Clarifications and Decisions
- **Decision:** The owner updated Logger and withdrew the Logger finding. Do not reopen it.
- **Decision:** Hub must show the same account settings on its plugin page and in Models. Match the containing surface in each location. This supersedes the old U2 restriction on new entry points.
- **Q:** Approve icon groups 01-06 in [the comparison](icons-review.png), preserving host commands and order? -> **A:** Yes, all six. Implementation remains open, do not ask again.
- **Decision:** One bottom-right notification above dialogs, tooltips above it. Show source, status icon, copy and dismiss icons, one message. Auto-dismiss by default. No ordinary save or VS Code launch success, one result per manual model catalog refresh.
- **Q:** Accept the [R4 direction and event table](notifications.md), including 5/10 second visible lifetimes and exceptions? -> **A:** Yes, approved on 2026-12-29 for all 18 event groups. Success/info: 5 s, warning/error: 10 s. Pause during interaction or when hidden. Manual dismissal for Logger errors and clipboard failure. Do not ask again about these decisions.
- **Decision:** The owner approved demo-first acceptance. Map requirements to tasks and testable scenarios. Extend standard demos to use product registrations, components and transitions. Record actual reference vs demo measurements. Live DSH checks are exceptional and need prior permission. No general hash or rebuild gate, no project rule changes.
- **Decision:** Remove the Router storage investigation from DSH-13, not a completed task. Deferred to [backlog item 6](../../backlog/BACKLOG.md#L45). Client notification scenarios R1-R2 and approved icons remain in scope.
- **Q:** May we run loopback previews and standard demos for DSH-13 with headless isolated Playwright? -> **A:** Yes, Vite preview of mockups only and standard demos on 127.0.0.1, including later checks. Stop owned processes afterwards. No live DSH, profile changes or installations.

## 3. Progress and Completed Tasks
- `[x] 0.1-0.4`: R3.1 planning and review recorded in prior history. No new approval inferred.
- `[x] 1.1-1.2, 2.1-2.4, 3.1-3.2`: Historical checks, not acceptance of the current build. See `git show ca9d5a0:openspec/changes/dsh-13-improve-plugin-settings-ux/memory.md`. The journal was removed by merge `0fb48e3`; this summary does not replace the earlier evidence.
- Follow-up: compared owner screenshots, R3.1, source, tests, historical review scope, live slot registrations and installed vs local client hashes. See [findings](review.md). No new browser acceptance or full test run.
- Two design reviews checked notification events and layout. The [R4 reference](mockups/notification-r4.png) is approved. The old Core test expects a top switch on focus overlap.
- `[x] 5.1`: `244b611` + [standalone HTML](mockups/index.html), Vite 8.4.2 preview on 127.0.0.1:4183, Playwright MCP Headless Edge 159, 100%, synthetic Home/Work, RU/EN, light/dark. No product code or build. MCP denied screenshot output to the project; used DOM bounds, styles, hit tests and keyboard actions. No live DSH.
- `01d5c54f`: code51 and design51 both passed after retests. 80 plugin/viewport/locale/theme combinations: expected and actual widths 328/388/408/408, right/bottom 16/16, height 76-133, no horizontal overflow. Source 12/600, message 13/19, icons 18 and 16, targets 32x32. 128 dialog/confirmation states: minimum control gaps 43 px to card and 7 px to tooltip. Tab cycles 11/6 controls, no background. Strict OpenSpec validation and git diff --check passed.
- `0bd09d42`: code51 and design51 found mixed pointer/Tab tooltip priority, copy feedback overlap, scrollbar width and a 1 px tooltip overlap with Edit models. `67661278`: corrected input priority, one copy result, available width, extra 8 px clearance; added Alt+L in account settings. Code passed; design found stale Ctrl+C feedback after Alt+L. `01d5c54f`: clear feedback on text replacement. Shift+Tab, Enter, Alt+L, Enter now select 42 RU characters, clear stale feedback, then select 28 EN characters. On 360/420/780x640 and 1440x900, Escape from confirmation, save models, Escape returned to the same gear; composer clearance 11.63/12.02/11.80/291 px.
- Playwright clock: queue success/error/warning/info advanced after 5/10/10/5 visible seconds. With 2 s elapsed, 6 s hover, 6 s simulated hidden and 7 s pending synthetic clipboard, success stayed for 2999 ms and advanced at 3000 ms. Logger error and denied copy still visible at 30/20 s; close removed the current item. Clipboard tests used synthetic adapters, not the system clipboard.
- `[x] 5.2`: [scenario matrix and demo measurements](notifications.md#сверка-с-демо). Vite 8.4.2, Playwright MCP Headless Edge 159, 100%, 127.0.0.1, client sources at `244b611` unchanged by 5.1 (`554cce2`). Standard `pnpm demo-*`: workspace-manager 5185 (workspace), openai-hub 5182 (hub), proxy-provider 5183 (proxy), agents-router 5181 and logger 5184 (router-logger). Confirmed loaded demo and Core modules. Baselines only, not product acceptance. Servers stopped.
- `45786377`: code51 found H5 retry leaked between accounts. design51 passed 26 examples and suggested clearer P4 copy. `7b9de016`: fixed both. Repeated all 26 via 4183, no page errors. W2/P2/R2/H3 produced local results only; remaining sampled outcomes one notification each, no queued duplicate. Confirmed silent saves, cancellations and retries. H1 error and H2 combined result each 328x95 at 360x640 RU; 408x95 on a 360 px panel at 1440x900. H5 with Home card 2: Work retained both; after switching surfaces and renaming Home, retry used the January 15 card only. P4 removed one assignment; no notice for an unassigned profile.
- Fixed overlay comparison only (mock vs current demo; panel widths differ, not panel acceptance): H1 failure 1280x720 RU light 408x95 vs 408x155; 360x800 EN dark 328x95 vs 328x155. W3 360x760 EN light 328 vs 338 wide. L2 1280x720 RU dark 408x76 vs 408x153. Mock frame widths 649/340, insets 16/16 throughout. See demo panel widths and lifetime gaps in the matrix.

## 4. Current State and Open Tasks
- **Status:** in-progress. Resumed at `244b611` with a clean tree. Only design work until 5.3 approval.
- Both code51 and design51 accepted `7b9de016` and matrix `07c2ce02` after retest. Strict OpenSpec validation and git diff --check passed. No package edits.
- `[ ] 5.3`: Check and present the interactive result for final approval.
- `[ ] 5.4-5.6`: Core Notification, NotificationHost, queue, modal and tooltip placement, visible-time tracking, copy fallback, tests and demo.
- `[ ] 5.7-5.11`: Apply approved event decisions in Workspace, Hub, Proxy, Router and Logger. Test both required and absent notifications in standard demos.
- `[ ] 4.1`: Implement approved groups 01-06 including Workspace demo menu keys, gear icons and Proxy hints.
- `[ ] 4.2`: Remove VS Code launch success, check command count and errors in useVscodeWorkflow. Reappearance after dismissal remains unverified.
- `[ ] 4.3-4.5`: Hub page registration, shared editor, scoped surface and spacing including Proxy, initial load and retry.
- `[ ] 4.7`: Run final checks after section 5 and 4.1-4.5, fill in scenario evidence in review.md.

## 5. Next Step for Resuming Agent
- At 5.3 request approval of the updated interactive scenes only. Continue with 5.4-5.11 and 4.1-4.5 after that approval; finish with 4.7. Preserve unrelated working tree and index changes.
