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
- `[x] 0.1`: [R1](../../../docs/dsh-13/index.html) (2026-12-28, SHA-256 fcabf747aa7acad56ed6afdc3c2bcb63b4046d9967c75398ce17369ff07c67ac). Standalone preview with all five plugins, DSH comparison and the four approved Workspace Manager images. Edge opened 32 scenarios in RU/EN, light/dark, 770/360 px panels without page errors or horizontal overflow. Checked dialog focus return, draft protection, save failure, import, Models, permissions and empty search. Synthetic data only, not the running plugins.

## 4. Current State and Open Tasks
- **Status:** in-progress
- **Open Tasks:**
  - `[ ] 0.2`: R1 ready for owner approval. Only the two Workspace Manager dialogs were approved earlier. Record the owner's explicit decision and revision here.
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
- Wait for the owner's response to R1. Revise and present again if requested. Do not start 0.3 without explicit approval of the full set or change plugin code before 0.4.
