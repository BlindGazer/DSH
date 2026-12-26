# Session Memory: dsh-12-migrate-dsh-040-rc1

## 1. Initial Command and Goal
- **User Command:** Compare DSH 0.3.0-rc.5 with 0.4.0-rc.1, plan the plugin migration and review it independently.
- **Goal:** Separate release-critical work from optional settings improvements. No implementation was requested.

## 2. Clarifications and Decisions
- **Decision:** A common 0.4.0-rc.1 floor is proposed, not approved. The old floor passes the loader but the old SDK range excludes 0.4.
- **Q:** Rollout order? -> **A:** Merge dsh-11-release-pipeline separately with release:skip first. Then update PR #10 from main and verify the new preview before plugin work. Keep release tooling out of this change.
- **Q:** Source version ownership? -> **A:** Use origin/main when merging main and as the last task of a package release, not GitHub Releases. Do not bump a correct number again. Later edits belong to the owner.
- **Decision:** Preserve workspace identity, restrictions and retry ordering. Defer U1/U2. See the companion review for evidence.
- **Q:** Where should folder permissions live? -> **A:** Option B, mandatory M2. Replace the plugin Edit action with Access permissions immediately after native workspace.edit. DSH owns the folder list; this dialog only changes readOnly. No per-folder settings page or second editor. Keep global settings, old metadata, agent tools, Git worktrees and VS Code fixes.

## 3. Progress and Completed Tasks
- Planning artifacts and independent review produced against cf3f40f. No implementation tasks completed or commits made.

## 4. Current State and Open Tasks
- **Status:** planning
- **Open Tasks:**
  - `[ ] 1.0-1.2`: verify the prerequisite and PR #10 preview, package manifests, compatibility data, SDK and lockfile.
  - `[ ] 2.1-2.5`: workspace registry, identity, storage, permissions, Git and VS Code.
  - `[ ] 2.6-2.7`: replace workspaceMenuAdapter and editor UI, remove settings editor links, verify native folders and host write protection.
  - `[ ] 3.1-3.2`: Router request finish and Workspace LLM augmentation.
  - `[ ] 4.1-4.3`: service keys, Hub catalog and transport.
  - `[ ] 5.1-5.5`: integrated checks, rollback and release review.
  - `[ ] 6.1-6.4`: optional settings work and checks.
  - `[ ] 7.1`: update all package versions from origin/main last, even if UI work is deferred.

## 5. Next Step for Resuming Agent
- Wait for dsh-11-release-pipeline to land with release:skip and for approval of migration and support floor. Before implementation run `openspec instructions apply --change dsh-12-migrate-dsh-040-rc1 --json` and read all context files. Use isolated synthetic profiles only.
