# Session Memory: dsh-rc5

## 1. Initial Command and Goal
- **User Command:** Create feature/dsh-rc.5 and a short migration plan only.
- **Goal:** Support DSH rc.5 without recurring manual version edits.

## 2. Clarifications and Decisions
- **Q:** Exact SDK versions? -> **A:** Use ^0.3.0-rc.5, minimum DSH >=0.3.0-rc.5, lock the tested set.
- **Q:** Removed APIs or Chat filtering? Which checks? -> **A:** Compare first requests in Chat and Standard. No path or rule changes.
- **Q:** Who pins CI versions? Which updates? -> **A:** Replace repo pins with automatic Node 26.x and pnpm 12.x selection.
- **Decision:** Incorporate both review findings in existing tasks. Check actual CI versions after the PR opens, not as a prerequisite to completing 1.1.
- **Decision:** Implementation approved. Commit each verified task in order. Use isolated test profiles, targeted research and independent final review. No installed DSH or user profile changes, push or PR.

## 3. Progress and Completed Tasks
- Previous release changes saved separately in 095a7ee. Reset release notes once for this branch.
- `[x] 1.1`: Checked all four Node selectors and pnpm latest-12 (12.x alone keeps the action bootstrap). Local frozen install kept Node 26.15.1, pnpm 12.30.1 and lockfile unchanged. All 49 release workflow tests passed.
- `[x] 1.2`: Updated SDK ranges and lockfile, removed two nested pnpm pins. Clean frozen install: one physical copy each of 40 rc.5 SDK packages, Cordis 4.2.1 and Schemastery 3.20.1. Both plugins resolve the same exact dsh-fs peer. All seven packages use pnpm 12.30.1.
- `[x] 1.3`: Updated five engines, release policy and bilingual docs. DSH app-boot evaluatePluginCompatibility rejected each frozen manifest for rc.4 and accepted it for rc.5 without exemptions. All 31 policy tests passed. Previous minimum checked against tag 1.1.2.
- `[x] 2.1`: Captured first requests twice with a local LlmAdapter on isolated rc.5 Web, using built-in presets, same project and linked folder. Chat exposed only web_fetch, no plugin calls or hints; Standard exposed all four commands and the Router hint. A real addir_list call returned the linked path. No discrepancy or plugin edits.
- `[x] 2.2`: pnpm fix, check, test (1142/1142), build and verify passed. Installed all five from directories in another clean rc.5 Web profile. After process restart, browser checks found all enabled and running. Router global settings, Workspace config, Proxy state, Hub account snapshot and Logger settings loaded successfully through their UIs. No real accounts or external model calls.
- `[x] 2.3`: Independent review of 23f7c6f..1e3b124, requirements and captured requests found no issues. Reviewer reran pnpm fix, test (1142/1142) and build (7/7) with a clean working tree. No fixes required.

## 4. Current State and Open Tasks
- **Status:** ready-for-review
- **Open Tasks:** None. All six implementation tasks are complete.

## 5. Next Step for Resuming Agent
- Only after the owner opens a PR, compare the actual post-install Node.js and pnpm versions in GitHub Actions with the CI selections.
