# Session Memory: dsh-9-core-overlays

## 1. Initial Command and Goal
- **User Command:** /backlog-plan, defer item 4; /openspec-apply-change dsh-9-core-overlays.
- **Goal:** Implement shared tooltip and dropdown placement for items 3 and 7 in dsh-core, not plugin-specific workarounds.

## 2. Clarifications and Decisions
- **Q:** Approve three changes? -> **A:** Merge both Hub groups into DSH-8; keep DSH-9 separate.
- **Q:** Confirm the two changes and Hub layouts? -> **A:** Yes, with field-local validation in DSH-8.
- **Q:** Approve tooltip v1? -> **A:** Owner questioned the tight standard DSH padding (3/7px) and requested a comparison.
- **Q:** Which v2 variant? -> **A:** Owner approved B and requested implementation on 2026-12-12. Use 8px vertical and 12px horizontal padding, 300px cap, 12px window margins, multiline above then below unless a side is specified.
- **Decision:** Preserve DSH tooltip and popover colors. Only sizing, wrapping and placement change for tooltips. The gray background was specific to the standalone Hub demo, not Core.
- **Decision:** Hub account work, proxy routing and the deferred testid inspector are unrelated.

## 3. Progress and Completed Tasks
- `[x] 1.1`: Compared DSH Desktop 0.2.2-rc.5 CSS/JS, Hub screenshot and external references. Approved docs/backlog/files/dsh-9-preview.html v2 B for 320x640, 1024x768 and 1920x1080 in design.md. Release notes reset once on this branch.

- `[x] 1.2`: Tooltip hook and SCSS match v2 B by compiled styles and measured-box tests for all three sizes, focus/hover, translated labels, resize and nested scroll. RU/EN docs updated. Build and all 626 tests passed. Live verification remains in 3.1.

- `[x] 2.1`: Portaled ThemedSelect to its dialog or theme root and used manual popover for the browser top layer above clipping and stacking contexts. Verified up/down, viewport bounds, last option, theme, scroll, resize and hidden fields in Core and Logger tests (83 passed).

- `[x] 2.2`: Verified pointer, search, disabled items, Tab, Escape, focus restoration and cleanup. Compared proxy-dropdown-clipped.png with Proxy modal overflow rules and tests for bottom-edge opening/selection without parent scroll. Added RU/EN docs. 133 targeted tests passed. DOM tests do not verify live rendering.

- `[x] 3.2`: Review found an offscreen selected option before menu height was applied. Reproduced with a failing dynamic geometry test and fixed scrolling on open and resize without overriding manual scroll. Independent repeat review passed. Root pnpm fix, check, build, test (642 tests in 100 files) and strict change validation passed. This does not cover live DSH verification.

## 4. Current State and Open Tasks
- **Status:** in-progress
- **Q:** Archive with 3.1 pending? -> **A:** Keep DSH-9 active and sync its requirements. Both overlay requirements are now in the main theme consistency spec alongside the Router isolation requirements.
- **Open Tasks:**
  - `[ ] 3.1`: RU/EN notes drafted in docs/current-release.md. Live checks pending for both examples at 320x640, 1024x768 and 1920x1080, in light/dark/custom themes, RU/EN. Do not mark complete from unit tests or the mockup.

## 5. Next Step for Resuming Agent
- Owner chose to send results or screenshots of the updated Hub and Proxy builds for 3.1. Compare with design.md and the spec, record only observed results, and include docs/current-release.md when closing 3.1. Mockups are not live UI evidence. No authenticated browser tool; direct HTTP returned 401. If visual issues require code changes, rerun review and checks.
