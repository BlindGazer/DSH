# Session Memory: dsh-13-improve-plugin-settings-ux

## 1. Initial Command and Goal
- **User Command:** Reuse DSH-13 for the deferred settings improvements, rename it for user experience and include review in implementation.
- **Goal:** Agree on a consistent DSH settings experience for all five plugins before implementation. Keep proxy editing on the plugin page without losing existing entry points or unsaved edits.

## 2. Clarifications and Decisions
- **Q:** Approve R3? -> **A:** Approved on 2026-12-28 with exactly one adjustment: Logger settings only on its plugin page, not duplicated in DSH settings. Keep Proxy and OpenAI Hub in Models. No reapproval needed for this adjustment; proceed with review, planning and all possible subsequent work while the owner is away.
- **Q:** Approve R2? -> **A:** Revise. Never silently drop fields or actions. Match the DSH workspace menu, spacing, add-provider button and one-line Logger rows. Restore account removal, model ordering, keys and paths. Use one persistent global notification design with copy and close across all five plugins.
- **Workflow requested by owner:** After mockup review for DSH consistency and functional parity, plan the work. Each implementation task must include an updated or new plugin demo and an independent agent comparing it against the approved mockup. Fix and repeat until clear. Final acceptance requires three independent agents on one revision: requirements; code quality, rules, reuse, efficiency and SOLID; visual fidelity, typography and DSH consistency. No push before all checks pass. Owner tests pre-release artifacts. No PR or merge authorized.
- **Q:** Approve R1? -> **A:** Revise Proxy Provider first. Show the 45 supplied providers, limit list height, default to providers in use, and search the entire catalog regardless of the switch. No approval yet. The sample group is independent of proxy assignment; DiscoveredProvider has no usage flag. Confirm the real inclusion rule before implementation.
- **Q:** Extend 1.2 to protect an edited draft when switching profiles or importing? -> **A:** Option 1. Save, discard or stay. A failed save keeps the editor open and cancels the pending action. This is not approval of the mockups.
- **Q:** Where should the deferred work go? -> **A:** Use the existing DSH-13. Former DSH-12 items 6.1, 6.2, 6.3 and 6.4 map to 1.1, 1.2, 2.1 and 3.1 respectively.
- **Decision:** The owner requires 0.1-0.4 in order. No design review before explicit owner approval of the full mockup revision. Changed mockups require renewed approval and review. No implementation until findings are resolved and the plan is reconciled.
- **Decision:** Deltas cover proxy-provider and workspace-manager. Keep model and provider-card access, one draft, existing authorization and routing. Do not change folder ownership, Git operations or entry points.
- **Q:** Which Workspace Manager dialogs should be implemented? -> **A:** The owner approved permissions and worktree A (three stacked rows, not cards), with no trailing ellipsis on Browse. Use the [approved revision](design.md#окна-workspace-manager) dated 2026-12-27, including narrow layouts.
- **Decision:** Review the implemented UX on the same build after checks. Previous findings belong to DSH-12 item 5.5, not to this checklist.

## 3. Progress and Completed Tasks
- `[x] 0.1`: [R1](../../../docs/dsh-13/index.html) (2026-12-28, SHA-256 fcabf747aa7acad56ed6afdc3c2bcb63b4046d9967c75398ce17369ff07c67ac). Standalone preview with all five plugins, DSH comparison and the four approved Workspace Manager images. Edge opened 32 scenarios in RU/EN, light/dark, 770/360 px panels without page errors or horizontal overflow. Checked dialog focus return, draft protection, save failure, import, Models, permissions and empty search. Synthetic data only, not the running plugins.

- `[x] 0.2`: Approved [R3.1](../../../docs/dsh-13/index.html), SHA-256 232a343aca9de2a60dcafe2dd317223c2afc72032392eb952657acf21e9e58c3. R3 with the requested Logger-only adjustment. Edge: all five Logger scenes on the plugin page and both Models entries retested in RU/EN at regular/360 px. R3: 35 scenes across themes and widths, menu keyboard navigation, model sorting by drag/keyboard, account add/remove, global notification queue, clipboard fallback, global and local masking and directory change. Synthetic data, no live auth, credentials, network, OS actions or file operations. QR and callback are illustrative.

- `[x] 0.3`: Four independent reviews of 994cd67 and the plan. No mockup changes. Carry these findings into implementation criteria:
  - Proxy / Router: distinguish selectable models from adapter registration and proxy assignment. Preserve authorization, global test URL, diagnostics, all conflicts and dirty state across entry points. Router needs three entries, one editor and poller, draft reset and reload after failure.
  - Hub / Core: keep inline identity and model errors, QR, callback, retries, reset selections and the specified 98/72 by 4 px bars. Background catalog failures stay silent. Bundled Core copies need one document queue, not a module singleton.
  - Logger / Workspace: replace the general section contract, tests and instructions. Keep both masking lists at both levels and normative "Сменить". Keep native commands, conditional deletion and all Git and permission checks.
  - Visual: Edge 159 opened 35 scenes across 2 widths, 2 locales and 2 themes without horizontal overflow. DSH type scale 16/14/12, controls 32, switch 36 by 20, add button 44. A notice hid both Hub dialog actions at 420x640 and 780x640. Translate queued content on locale change and restore focus to the opener after Escape, not the body.

- `[x] 0.4`: Strict validation passed. Added Logger and theme deltas, Proxy draft and filter scenarios. Engineering choice: DSH ModelCatalog.routableProviders, not proxy assignment or history. No separate owner decision on the API. The old 1.1 and 1.2 form one Proxy delivery (1.2), old 2.1 runs for each plugin, old 2.2-2.4 are one Workspace delivery (2.2).

## 4. Current State and Open Tasks
- **Status:** in-progress
- **Open Tasks:**
  - `[ ] 1.1-2.4`: Core, Proxy, Router, Workspace, Hub and Logger. Each needs implementation, tests, a real demo and independent browser review against R3.1.
  - `[ ] 3.1-3.2`: Integrated checks, bilingual note, three independent reviews on one revision before push.

## 5. Next Step for Resuming Agent
- Implement the [reconciled plan](tasks.md), recording review results here. Do not touch unrelated changes.
