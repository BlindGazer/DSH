# Session Memory: dsh-12-migrate-dsh-040-rc1

## 1. Initial Command and Goal
- **User Command:** /openspec-apply-change dsh-12-migrate-dsh-040-rc1 on feature/DSH-0.4.0 (PR #10).
- **Goal:** Implement and independently verify sections 1-5 and 7 with a team. Defer U1/U2. Use isolated synthetic profiles only, never the working profile.

## 2. Clarifications and Decisions
- **Q:** Support floor? -> **A:** Owner approved >=0.4.0-rc.1 for all five plugins, not libraries. Keep older releases intact.
- **Q:** Wait for DSH-11? -> **A:** No. Owner is handling DSH-11 separately and requested parallel implementation. Leave 1.0 open until the real preview passes. No change to release tooling here.
- **Q:** Source version ownership? -> **A:** Use origin/main when merging main and as the last task of a package release, not GitHub Releases. Do not bump a correct number again. Later edits belong to the owner.
- **Decision:** Preserve workspace identity, restrictions and retry ordering. Defer U1/U2. See the companion review for evidence.
- **Q:** Where should folder permissions live? -> **A:** Option B, mandatory M2. Replace the plugin Edit action with Access permissions immediately after native workspace.edit. DSH owns the folder list; this dialog only changes readOnly. No per-folder settings page or second editor. Keep global settings, old metadata, agent tools, Git worktrees and VS Code fixes.
- **Decision:** No release automation edits here. Confirm integration of origin/main and the support floor separately. Commit each verified task locally with its checklist and memory update. Ask before push, merge or publication.

## 3. Progress and Completed Tasks
- `[x] 3.3`: Found in 5.2. Reproduced false negative explanation on old code. Changed only the formatter, tested a match, exclusion and miss against actual selection. 192 tests, fix/check/build and the real Host before and after restart passed; the selected case.ts rule now reports rule path matched. RU/EN updated.
- `[x] 2.9`: Reproduced 89/90 on a shared worker before the fix. Module reset before and after the mock and an assertion on the actual rename target: 90/90, four independent shuffled runs covering both file orders 90/90 each, fix/check and all 1695 tests passed. Product remains 6d2ed58.
- `[x] 2.8`: Four assertions failed before the change. After opt-in Core dialog focus and named switches, 80/80 targeted tests, fix, check, build, four initial renderings of the actual client with synthetic shell and API in headless Edge passed. Verified initial focus, long paths, visible labels at 410 and 860 px, light and dark RU/EN and accessible state.
- `[x] 5.3`: Product 8578ce6: Real Desktop Host presets, controlled local adapter. Chat: no four tools or hints. Standard: all four, one active instruction during and after a same-step retry with cwd change and controlled message replacement. Linked read succeeded, write blocked, contents preserved.
- `[x] 5.2`: Product 8578ce6: 12/12 real Desktop Host scenarios (five separate plus combined, clean and migrated) passed without exemptions. Six rc.5 restorations, six files each. Separate real permission run denied write, edit and apply_patch while allowing read and a project write before and after restart. See verification.md.
- `[x] 5.4`: 606 focused tests passed. Four scenarios repeated after the full build: each provider assigned alone, with Logger and without. One loopback CONNECT refused (407), no direct fallback, one other synthetic SSE stream completed; no proxy or account secrets or prompt markers in JSONL.
- `[x] 2.7`: Workspace 234/234; both themes in jsdom, cancellation, access loss, disabled enforcement, changed resources, preserved metadata and guarded write/edit/apply_patch. Live isolated Desktop rc.1 Host: changed a native folder flag, stale save 409, reopened from another session after restart, read allowed, write denied, project write allowed, restored six files. Updated RU/EN. pnpm fix also normalized two target sources and the recovery test.
- `[x] 2.5`: 180 combined tests passed including real Git cases with unique, absent, conflicting, nested, changed and unavailable owners. Confirmed retention before mutation, partial-result warnings after Git and no client-side path deletion. RU/EN updated; Git and the registry are not one transaction.
- `[x] 2.4`: 180 mixed tests and a targeted rerun passed. Checked shared main paths, unowned sessions, temporary links, live cwd, role changes and saved restrictions. Real Cordis returned distinct wrappers per get; retaining one scoped registry fixed migration. Repeated clean, rc.5 and permission runs in isolated Desktop rc.1 Host: 3/3, with restart, actual read, blocked write and restored files.
- `[x] 2.3`: 107 tests passed including 11 migration cases. Preserved metadata, restrictions and empty lists across restart. Ambiguous, missing and unavailable owners remain unresolved until confirmation. Tested corrupted files, interrupted rename, locking, stale concurrent writes, exact owner routes and rejected path-only requests. Server bundle and Workspace type checks passed.
- `[x] 4.3`: 341 Hub tests and bundle verification passed, repeated 3 controlled streaming tests: high reached POST, off rejected before dispatch, limits 64000/4096 and explicit 2048 passed separately. One physical pi-ai 1.11.0. No live provider contacted.
- `[x] 2.6`: Both DSH menu triggers use workspaceId. Permissions order 101 after native edit 100. Checked settings, picker, Git, VS Code and access revocation. 53/53 client tests, client build and bundle verification passed. Combined rerun: 78/78. Saving follows in 2.7.
- `[x] 2.2`: Real Git and controlled VS Code spawn: 63/63 cases. Verified environment, directory and file identities, stale and missing targets, profile and external links, rechecks before actions. Combined rerun: 78/78. ID persistence follows in 2.3.
- `[x] 3.2`: pnpm typecheck passed for all 15 projects. Compile-time assertions cover registered and undeclared sources; context test confirms a single unchanged block per turn. Repeated together with menu and target checks: 78/78.
- `[x] 4.2`: 105 catalog and runtime tests passed; repeated the 3 new cases. Synthetic registry/API responses verify dynamic versions, disabled models, response-only models, limits, empty response and preserved settings on failure. No bundled catalog update warranted.
- `[x] 2.1`: Synthetic rc.5 recovery tests 2/2. Restored six files after clearing originals, compared bytes, workspace/session IDs, paused schedule, aliases and permissions. RU/EN rollback guides. JSON and JSONL only, not a live upgrade.
- `[x] 4.1`: 484 tests for Hub and Logger twice; 25 client and bundle cases repeated. Checked lookup after mount, read, save, failures and one subscription per activation. Both builds and four type checks passed.
- `[x] 3.1`: Router suite 197/197, 10 request-finish cases repeated on rc.1. One continuation, immediate/deferred compaction, success, errors, cancellation, unload and non-merge pass. RU/EN updated.
- `[x] 1.2`: Clean frozen install (Node 26.15.1, pnpm 12.30.1), 46 unique DSH/Cordis/Schemastery packages, exact fs peer and shared physical fs pair for Router and Workspace. 83 library and manifest tests passed. pnpm generated 50 exact age exceptions for the requested release; without those a clean install rejected the new SDK within its first 24 hours.
- `[x] 1.1`: Updated five manifests and RU/EN instructions. Seven product checks passed. Desktop app-boot 0.4.0-rc.1 evaluatePluginCompatibility with no exemptions rejected each plugin at 0.3.0-rc.5 and 0.4.0-alpha.3, accepted at 0.4.0-rc.1; neither library declares engines.dsh. Release fixtures remain with DSH-11; recheck its product data on integration.
- Planning review used cf3f40f. On 2026-12-27 checked the project rules, apply context, DSH-13 protocol and installed Desktop 0.4.0-rc.1 guides. Both changes pass strict OpenSpec 2.4.2 validation. No implementation item completed.
- 1.0 blocked: origin/main abcb3cf (PR #9, feature/dsh-11-release-automation, no release:skip event) is already the parent of PR #10 at 521cf00. The required dsh-11-release-pipeline plan is in #10, not implemented in main. Its archive policy still requires >=0.3.0-rc.5. Latest stable 1.1.2; root and all seven packages already 1.1.3 in #10.
- GitHub runs 52024722416 and 52024938181 succeeded on the old workflow. The preview for 521cf00 is 1.1.3-pr.10.8.1 under pr-10, not 1.1.3-dsh-0.4.0 under dsh-0.4.0. This does not verify the requested migration.
- Independent preflight only (2026-12-27): skeptic found no release from #9 but runs 51668510675 and 51675128630 failed, not a proven skip. Quality checked HTTP HEAD: 7/7 old URLs returned 200, 7/7 expected URLs returned 404. Rules found read-only PR builds but legacy stable ledger writes and skip treated as patch for previews. Keep pr-10 until the replacement is verified. No candidate review yet.

## 4. Current State and Open Tasks
- **Status:** in-progress
- **Open Tasks:**
  - `[ ] 1.0`: integrate separate DSH-11 after approval and verify the PR #10 preview.
  - `[ ] 5.1`: project checks.
  - `[ ] 5.5`: final independent review and release notes.
  - `[ ] 6.1-6.4`: optional settings work and checks.
  - `[ ] 7.1`: update all package versions from origin/main last, even if UI work is deferred.

## 5. Next Step for Resuming Agent
- Work on 1.1 onward in parallel. Once DSH-11 lands with release:skip, verify no publication, obtain approval to integrate origin/main, reconcile product compatibility data and repeat 1.0 on the updated PR before acceptance.
