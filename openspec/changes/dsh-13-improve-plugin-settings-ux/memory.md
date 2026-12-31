# Session Memory: dsh-13-improve-plugin-settings-ux

## 1. Initial Command and Goal
- **User Command:** Recheck missed DSH-13 settings issues, agree on icons and notification behavior, and prevent premature acceptance.
- **Goal:** Verify settings entry points, actions and feedback across five plugins against the approved [design](design.md). Resume at [5.8, OpenAI Hub](#5-next-step-for-resuming-agent).

## 2. Clarifications and Decisions
- **Q:** Approve [icon groups 01-06](icons-review.png) without changing host commands or order? -> **A:** Yes, all six. Implementation is 4.1.
- **Q:** Approve [R4 and all 18 event groups](notifications.md)? -> **A:** Yes (2026-12-29). One bottom-right card above dialogs, below tooltips. Count visible time only: success/info 5 s, warning/error 10 s. Logger errors and clipboard refusal require dismissal. Ordinary saves and VS Code launch success are silent. One result per manual model refresh.
- **Decision:** Owner approved the [revised interactive set](mockups/index.html), HTML blob `65797321`, on 2026-12-30. Use Core select insets, red deletion icons, grouped Proxy actions and no redundant headings. No further design approval needed for these decisions.
- **Decision:** Hub uses the same account editor on its package page and in Models, matching each surface. The owner withdrew the Logger placement finding. Router storage is out of scope ([backlog item 6](../../backlog/BACKLOG.md#L45)); R1-R2 and icons remain.
- **Q:** May we run the mockup preview and standard demos for later checks? -> **A:** Yes, on 127.0.0.1 with isolated headless Playwright and synthetic data. Stop owned processes afterwards. No live DSH, profile changes, installations or separate integration environment without explicit permission.

## 3. Progress and Completed Tasks
- `[x] 0.1-3.2`: Historical R3.1 work only, not acceptance of the current build. See [review scope](review.md) and the journal at `ca9d5a0`.
- `[x] 5.1-5.3`: R4 scenes `554cce2`, [demo matrix](notifications.md#сверка-с-демо) `aa7c7e0`, owner approval `23c949e`. code51 and design51 accepted the revised set. 312 scene opens, 26 event examples, keyboard and focus returns checked. This is the reference, not product acceptance.

Final accepted revisions only. The linked reviews contain paired measurements, corrections and retests. Commit IDs identify the exact files; package fingerprints identify the reviewed working trees.

| Task | Commit / fingerprint | Verified behavior | Targeted / full tests passed | Accepted by |
| --- | --- | --- | --- | --- |
| [5.4](review.md#54-состав-карточки-core) | `a6d9823` / `81b03480` | Core card, translation, pending copy, owner handoff and focus after dismissal | 188 / 1936 | code54, design54 |
| [5.5](review.md#55-положение-и-фокус) | `9d7cb38` / `64124376` | Fixed 16 px offsets, tooltips, modal and page clearance, keyboard and pointer retries across clients | 198 / 1948 | code55r3, design55r3 |
| [5.6](review.md#56-время-и-очередь) | `38accac` / `d55dc8e4` | Visible deadlines, manual exceptions, v1 queue handoff and clicks during expiry or rotation | 242 / 1972 | code56, design56 |
| [5.7](review.md#57-workspace-manager) | `24698be` / `c7d6d9d8` | Workspace W1-W4: both forms, permissions, worktree outcomes and VS Code failures. Launch success is still 4.2. | 425 / 2000 | code57r2, design57r2 |
| [5.8](review.md#58-openai-hub) | `75554641` | Hub H1-H6 in both demo entries. Late catalogs preserve edits. Reset retries survive rollback, not account replacement. Cancellation waits for final state. Last manual dismissal restores page focus. | 581 / 2075 | code58r5, design58r5 |

## 4. Current State and Open Tasks
- **Status:** in-progress. [Tasks](tasks.md): 20/29 complete. Branch `feature/dsh-13-ux`, last completed stage 5.8. Preserve unrelated edits.
- `[ ] 5.9-5.11`: Proxy P1-P4, Router R1-R2, Logger L1-L2. Verify both required and absent notifications and the approved layout in each demo.
- `[ ] 4.1-4.2`: Implement approved icons and verify one VS Code launch per explicit action, silent success, errors and no replay.
- `[ ] 4.3-4.5`: Ship the Hub page and verify shared state, Hub and Proxy surfaces, and initial account loading, empty and retry states.
- `[ ] 4.7`: Repeat 3.1 and all three independent reviews from 3.2. Complete the [scenario evidence](review.md#проверки-в-демо). No push, PR or merge authorized.

### Verification record
- Last tested candidates above: `pnpm fix`, `pnpm check`, `pnpm build`, `pnpm verify:code-sharing`, `pnpm verify:tree-shaking`, `pnpm --filter @kalex/dsh-core verify`, `pnpm version:sync --check` (seven packages at 1.1.4), `pnpm test --testTimeout=15000`, `git diff --check`, `openspec validate dsh-13-improve-plugin-settings-ux --strict`. For 5.7 and 5.8 also run package `verify` and targeted tests with Core. For Hub: `pnpm --filter @kalex/dsh-openai-hub verify` and `pnpm test packages/dsh-core packages/dsh-openai-hub --silent --testTimeout=15000`.
- Browser: Vite 8.4.2, isolated Playwright MCP Headless Edge 159, 100%, DPR 1, RU/EN, light/dark. Use `pnpm demo-<name> --host 127.0.0.1 --strictPort` and `pnpm exec vite preview --outDir openspec/changes/dsh-13-improve-plugin-settings-ux/mockups --host 127.0.0.1 --port 4183 --strictPort`. Verify served R4 and Vite sources. Hub (5182): synthetic Home/Work, both entries, panels 780/540/539/360 px, focus at 420/780x640, card widths 388/408 px with 16 px offsets. See [Hub measurements and scenarios](review.md#58-openai-hub).
- Package fingerprint before staging (PowerShell, excludes OpenSpec notes): `git ls-files -mo --exclude-standard -- packages | Sort-Object -Unique | ForEach-Object { if(Test-Path -LiteralPath $_ -PathType Leaf){"$_ $(git hash-object --no-filters -- $_)"}else{"$_ DELETED"} } | git hash-object --stdin`.

## 5. Next Step for Resuming Agent
1. Continue 5.9: verify [P1-P4](notifications.md#proxy-provider) on the plugin page, in Models and from provider cards. Use the cached OpenSpec CLI if not on PATH.
2. Follow the [per-task review rules](tasks.md#обязательная-проверка-каждой-задачи-разработки): two independent clean code and design verdicts on the same revision after every fix. Record evidence before closing and committing each task. Continue in the order above.
