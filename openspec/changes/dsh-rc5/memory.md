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

## 4. Current State and Open Tasks
- **Status:** in-progress
- **Open Tasks:**
  - `[ ] 1.2`: Package manifests, lockfile, exact filesystem peers.
  - `[ ] 1.3`: Update minimum version, release policy and docs. Test each unchanged manifest against DSH rc.4 (reject) and rc.5 (accept).
  - `[ ] 2.1`: Router and Workspace Manager mode checks.
  - `[ ] 2.2`: Build, tests and isolated install.
  - `[ ] 2.3`: Review and recheck.

## 5. Next Step for Resuming Agent
- Update SDK and related ranges, then verify a clean frozen install for 1.2.
