# Session Memory: dsh-13-review-dsh-040-rc1

## 1. Initial Command and Goal
- **User Command:** Independently review each migration item, give each agent a useful plan, then review all items together in a separate OpenSpec change.
- **Goal:** Preserve the review evidence and distinguish plan review from future release verification.

## 2. Clarifications and Decisions
- **Decision:** Three reviewers independently assessed the same decisions, including the added M6a. The lead checked sources and cross-plugin consequences. The first pass did not cover public release naming.
- **Q:** Sequence and version task? -> **A:** Verify the release:skip automation change first, then PR #10 on refreshed main. Review-only work must not bump packages. Keep the original findings separate from later evidence.
- **Q:** Workspace permissions UI? -> **A:** Option B, an adjacent workspace menu action, not a second editor or per-folder settings. Added after the first review; verify all three perspectives on M2 tasks 2.6-2.7.

## 3. Progress and Completed Tasks
- Plan review complete in results.md. Workspace identity and Router retry ordering are release risks. No candidate was implemented or exercised. No release verification tasks completed.

## 4. Current State and Open Tasks
- **Status:** planning
- **Open Tasks:**
  - `[ ] 1.0-1.2`: verify rollout and preview, pin a candidate revision and synthetic data.
  - `[ ] 2.1-2.4`: collect independent necessity, quality and policy reviews, including the native folder list and access dialog.
  - `[ ] 3.1-3.4`: reconcile evidence, verify interactions and recovery, issue a separate release verdict.

## 5. Next Step for Resuming Agent
- After dsh-11-release-pipeline lands and an approved candidate exists, on request read `openspec instructions apply --change dsh-13-review-dsh-040-rc1 --json` and its context files. Keep post-merge checks separate from pre-merge approval.
