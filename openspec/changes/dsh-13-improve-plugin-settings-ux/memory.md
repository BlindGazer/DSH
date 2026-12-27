# Session Memory: dsh-13-improve-plugin-settings-ux

## 1. Initial Command and Goal
- **User Command:** Reuse DSH-13 for the deferred settings improvements, rename it for user experience and include review in implementation.
- **Goal:** Agree on a consistent DSH settings experience for all five plugins before implementation. Keep proxy editing on the plugin page without losing existing entry points or unsaved edits.

## 2. Clarifications and Decisions
- **Q:** Where should the deferred work go? -> **A:** Use the existing DSH-13. Former DSH-12 items 6.1, 6.2, 6.3 and 6.4 map to 1.1, 1.2, 2.1 and 3.1 respectively.
- **Decision:** The owner requires 0.1-0.4 in order. No design review before explicit owner approval of the full mockup revision. Changed mockups require renewed approval and review. No implementation until findings are resolved and the plan is reconciled.
- **Decision:** Deltas cover proxy-provider and workspace-manager. Keep model and provider-card access, one draft, existing authorization and routing. Do not change folder ownership, Git operations or entry points.
- **Q:** Which Workspace Manager dialogs should be implemented? -> **A:** The owner approved permissions and worktree A (three stacked rows, not cards), with no trailing ellipsis on Browse. Use the [approved revision](design.md#окна-workspace-manager) dated 2026-12-27, including narrow layouts.
- **Decision:** Review the implemented UX on the same build after checks. Previous findings belong to DSH-12 item 5.5, not to this checklist.

## 3. Progress and Completed Tasks
- Planning only. Two Workspace Manager dialog mockups approved and added to the delta and tasks. This is not approval or independent review of the full five-plugin set. No implementation tasks completed.

## 4. Current State and Open Tasks
- **Status:** planning
- **Open Tasks:**
  - `[ ] 0.1`: Designer prepares a standalone preview under docs/ for all five plugins using the DSH shell, Material 3 and Core references in design.md.
  - `[ ] 0.2`: Show the set to the owner, wait for explicit approval and record the link, revision and decision here.
  - `[ ] 0.3`: Independently review only the approved revision against DSH, project rules, scenarios and feasibility. Record findings per plugin.
  - `[ ] 0.4`: Reconcile tasks and acceptance criteria, update artifacts as needed or record why no change is needed. Resolve findings and run strict validation before coding.
  - `[ ] 1.1`: Extract the shared editor from ProxySettingsContent.tsx. Add one keyed page in src/client/app/index.tsx. Update test/shell-locale.test.tsx (currently rejects the slot) and scripts/verify-release.ts in dsh-proxy-provider.
  - `[ ] 1.2`: Verify parity and shared state, remove only the redundant detail action and its old assertions, update RU/EN instructions and test access loss and accessibility.
  - `[ ] 2.1`: Verify the existing client registrations and navigation for Router, Workspace, Hub and Logger as listed in design.md. Document gaps, if any.
  - `[ ] 2.2`: Update PermissionsModal.tsx and WorkspaceManager.module.scss. Restore explicit 12 px labels and keep the 36 by 20 switch. Test draft and save behavior.
  - `[ ] 2.3`: Update WorktreeModal.tsx, WorktreeModal.module.scss and WorkspaceManagerLocalization.ts. Replace horizontal cards with stacked choices, scope typography and test all three modes.
  - `[ ] 2.4`: Compare both dialogs with the approved references at normal and narrow widths in both themes and locales. Include results in 3.1.
  - `[ ] 3.1`: Run project checks, verify transitions and persistence, obtain independent review and repeat affected checks and review after fixes.

## 5. Next Step for Resuming Agent
- When asked to start DSH-13, read its apply context and use the designer skill for 0.1 only. Include the approved Workspace Manager dialogs unchanged. Present the full set in 0.2 and wait for approval. Do not start at 1.1.
