# Session Memory: dsh-rc5

## 1. Initial Command and Goal
- **User Command:** Create feature/dsh-rc.5 and a short migration plan only.
- **Goal:** Support DSH rc.5 without recurring manual version edits.

## 2. Clarifications and Decisions
- **Q:** Exact SDK versions? -> **A:** Use ^0.3.0-rc.5, minimum DSH >=0.3.0-rc.5, lock the tested set.
- **Q:** Removed APIs or Chat filtering? Which checks? -> **A:** Compare first requests in Chat and Standard. No path or rule changes.
- **Q:** Who pins CI versions? Which updates? -> **A:** Replace repo pins with automatic Node 26.x and pnpm 12.x selection.
- **Decision:** Incorporate both review findings in existing tasks. Check actual CI versions after the PR opens, not as a prerequisite to completing 1.1.

## 3. Progress and Completed Tasks
- Previous release changes saved separately in 095a7ee. Plan reviewed; no implementation tasks completed.

## 4. Current State and Open Tasks
- **Status:** planning
- **Open Tasks:**
  - `[ ] 1.1`: Check CI configuration and prevent pnpm version fallback locally.
  - `[ ] 1.2`: Package manifests, lockfile, exact filesystem peers.
  - `[ ] 1.3`: Update minimum version, release policy and docs. Test each unchanged manifest against DSH rc.4 (reject) and rc.5 (accept).
  - `[ ] 2.1`: Router and Workspace Manager mode checks.
  - `[ ] 2.2`: Build, tests and isolated install.
  - `[ ] 2.3`: Review and recheck.

## 5. Next Step for Resuming Agent
- Wait for implementation approval, then run `openspec instructions apply --change dsh-rc5 --json`.
