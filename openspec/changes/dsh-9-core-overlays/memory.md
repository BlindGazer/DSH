# Session Memory: dsh-9-core-overlays

## 1. Initial Command and Goal
- **User Command:** /backlog-plan, defer item 4; /openspec-apply-change dsh-9-core-overlays.
- **Goal:** Implement shared tooltip and dropdown placement for items 3 and 7 in dsh-core, not plugin-specific workarounds.

## 2. Clarifications and Decisions
- **Q:** Approve three changes? -> **A:** Merge both Hub groups into DSH-8; keep DSH-9 separate.
- **Q:** Confirm the two changes and Hub layouts? -> **A:** Yes, with field-local validation in DSH-8.
- **Q:** Approve tooltip v1? -> **A:** Owner questioned the tight standard DSH padding (3/7px) and requested a comparison.
- **Q:** Which v2 variant? -> **A:** Owner approved B and requested implementation on 2026-12-12. Use 8px vertical and 12px horizontal padding, 300px cap, 12px window margins, multiline above then below unless a side is specified.
- **Decision:** Hub account work, proxy routing and the deferred testid inspector are unrelated.

## 3. Progress and Completed Tasks
- `[x] 1.1`: Compared DSH Desktop 0.2.2-rc.5 CSS/JS, Hub screenshot and external references. Approved docs/backlog/files/dsh-9-preview.html v2 B for 320x640, 1024x768 and 1920x1080 in design.md. Release notes reset once on this branch.

- `[x] 1.2`: Tooltip hook and SCSS match v2 B by compiled styles and measured-box tests for all three sizes, focus/hover, translated labels, resize and nested scroll. RU/EN docs updated. Build and all 626 tests passed. Live verification remains in 3.1.

- `[x] 2.1`: Portaled ThemedSelect to its dialog or theme root and used manual popover for the browser top layer above clipping and stacking contexts. Verified up/down, viewport bounds, last option, theme, scroll, resize and hidden fields in Core and Logger tests (83 passed).

- `[x] 2.2`: Verified pointer, search, disabled items, Tab, Escape, focus restoration and cleanup. Compared proxy-dropdown-clipped.png with Proxy modal overflow rules and tests for bottom-edge opening/selection without parent scroll. Added RU/EN docs. 133 targeted tests passed. DOM tests do not verify live rendering.

## 4. Current State and Open Tasks
- **Status:** in-progress
- **Open Tasks:**
  - `[ ] 3.1`: verify both examples in DSH and prepare bilingual notes.
  - `[ ] 3.2`: repository checks, strict validation and final review.

## 5. Next Step for Resuming Agent
- Verify the updated Hub and Proxy builds in DSH for 3.1. Mockups are not live UI evidence. Live DSH checks need authenticated browser access; direct HTTP returned 401.
