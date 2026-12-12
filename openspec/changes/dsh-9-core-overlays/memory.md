# Session Memory: dsh-9-core-overlays

## 1. Initial Command and Goal
- **User Command:** /backlog-plan, defer item 4.
- **Goal:** Plan shared tooltip and dropdown placement for items 3 and 7 in dsh-core, not plugin-specific workarounds.

## 2. Clarifications and Decisions
- **Q:** Approve three changes? -> **A:** Merge both Hub groups into DSH-8; keep DSH-9 separate.
- **Q:** Confirm the two changes and Hub layouts? -> **A:** Yes, with field-local validation in DSH-8.
- **Decision:** Hub name uniqueness and account mockups belong to DSH-8. DSH-9 tooltip mockups still need explicit owner approval before tooltip implementation. Proxy routing and the deferred testid inspector are unrelated.

## 3. Progress and Completed Tasks
- Planning artifacts complete and strict validation passed. No implementation tasks completed.

## 4. Current State and Open Tasks
- **Status:** ready-for-review
- **Open Tasks:**
  - `[ ] 1.1`: compare installed DSH and established practices; obtain approval for narrow, regular and wide tooltip layouts in design.md.
  - `[ ] 1.2`: Tooltip, tooltip-placement.ts and coreStyles.module.scss allow excessive width on large screens. Verify wrapping and document it.
  - `[ ] 2.1`: ThemedSelect menu is absolutely positioned inside a clipping ancestor. Check theme and viewport bounds.
  - `[ ] 2.2`: root-only focus and outside checks need to include the detached menu. Verify keyboard, search, dismissal and docs.
  - `[ ] 3.1`: verify both examples in DSH and prepare bilingual notes.
  - `[ ] 3.2`: repository checks, strict validation and final review.

## 5. Next Step for Resuming Agent
- Wait for explicit implementation authorization. Then load openspec-apply-change, run `openspec instructions apply --change dsh-9-core-overlays --json`, read context files and start 1.1 before tooltip edits.
