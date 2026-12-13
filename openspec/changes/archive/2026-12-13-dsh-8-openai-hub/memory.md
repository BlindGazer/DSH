# Session Memory: dsh-8-openai-hub

## 1. Initial Command and Goal
- **User Command:** /openspec-apply-change dsh-8-openai-hub after /backlog-plan, defer item 4.
- **Goal:** Implement and verify Hub items 1, 2, 5, 6 and 8 together.

## 2. Clarifications and Decisions
- **Q:** When should the owner compare the built UI in DSH? -> **A:** Once at the end.
- **Q:** What was the result of the DSH comparison? -> **A:** Finish the remaining items now. The owner will verify at the end. Separate implementation and automated evidence from live acceptance; no owner result reported yet.
- **Q:** Split Hub UI and data into DSH-8 and DSH-10? -> **A:** No, merge both into DSH-8.
- **Q:** Are model names unique globally or per account? -> **A:** Per account, including disabled rows and original names restored by clearing a field.
- **Q:** Confirm two changes? -> **A:** Also separate account display names from IDs, auto-fill IDs, remove login suffixes and show mockups.
- **Q:** Require unique account names across Hub? -> **A:** Yes.
- **Q:** Approve the proposed mockups and both plans? -> **A:** Yes. Specific validation errors below each affected field only, never separate notifications.
- **Q:** Revise the mockup and DSH-8 design, requirements and memory without implementing the plugin? -> **A:** Yes. Restore Rename with a tooltip explaining both fields. Use a separate modal returning to the same account. No panel heading or count row; show the count in Add account only for multiple accounts.
- **Decision:** Fit the actual panel width, including narrow containers in wide windows. Preview home with both limits and work with weekly only. Derive the displayed limits from data, not account names.
- **Decision:** See design.md for approved layouts. Keep config and routing IDs; display home/Astra. Only initial post-login list loading and explicit list refresh failures notify. Keep the reset count separate from ordinary credits.

- **Q:** Approve the help preview or adjust it? -> **A:** The owner requested a revised panel mockup: match the 760px layout at 559.11px with some margin. The screenshot measures the footer inside the dialog, not the outer preview frame. No production changes until approval.

- **Q:** Approve the combined panel and field help mockup? -> **A:** Yes. Remove the 559.11px preset, use 540px and proceed with the demo and implementation.

## 3. Progress and Completed Tasks
- The owner requested side-by-side name and ID fields in both forms, with the name first, and confirmed the other decisions. Keep stacked labels on account panels.
- Offline component preview for review: docs/backlog/files/dsh-8-preview.html. Simulated actions only, not verified in a running DSH instance. Planning artifacts complete and strict validation passed.
- `[x] 1.1`: Optional displayName, effective-name uniqueness, typed login/update conflicts, recheck before credential writes. Verified legacy data, remount, reauthentication and an OAuth race (56 tests, pnpm fix and check). Release notes reset once.
- `[x] 1.2`: Shared name and ID fields, suggestions, ID warning, separate rename dialog and return to settings. Verified add, edit, cancel, keyboard and pending reset migration (56 UI tests, fix and check).
- `[x] 1.3`: Localized TextField errors for both forms, including immediate and polled server conflicts. Only draft IDs reach host field validation; existing keys remain strict. Verified all ID reasons, independent corrections, no writes or notifications, live translation (124 tests, fix and check).
- `[x] 2.1`: Shared model naming in list, resolve and prepare. Blank names restore the original Hub slug. Tested stable selection ID across refresh and host restart, provider stream ID, credentials and editor (127 tests). Live shell display remains part of 4.1.
- `[x] 2.2`: Per-account conflicts by model ID, including disabled and cleared rows. Restore legacy labels only for publication, including cascading collisions. Verified ordering, server refusal without writes, translated inline errors and correction (129 tests, fix and check).
- `[x] 3.1`: Only first post-login and explicit catalog refresh failures notify. Joined requests, concurrent accounts, transport vs response errors, silent polling, visibility, retry and late snapshots covered. Root fix, check, build and 224 Hub tests passed.
- `[x] 3.2`: Persist reset counts independently of ordinary balance and limit timestamps, without caching actionable cards. Verified zero vs unknown, legacy cache, restart, separate accounts, deletion, stale responses, simulated redemption and repeated opening without extra requests (15 focused tests, 224 Hub tests).
- `[x] 3.3`: Updated both guides and outage examples for refresh notifications, limits, ordinary balance and reset count. Compared labels with translations and behavior with 20 targeted tests.
- `[x] 4.2`: Reviewed final diff and UX findings. Reused root decorator transform in Hub Vitest after package-only collection failure. Repeated pnpm fix, check, build (7 packages), test (661/661), package tests (224/224), strict OpenSpec and diff checks after fixes. Recheck affected areas if owner requests changes.
- `[x] 1.4`: Compared the panel grid and 560px container rule with the approved layouts by source review. Updated both guides. Component tests cover both themes and sign-in methods, equal and long names, one vs two limits, titles and account count. Repeated 90 client tests. Live geometry belongs to owner acceptance.
- `[x] 2.3`: Core footer outside the list, one active dialog and bounded height. Checked the shrink chain and narrow rows in SCSS. The 60-row test covers focusing the last input, inline conflict, Cancel, Escape, correction, Save, busy lock and last enabled checkbox. Updated both examples. Repeated all repo checks, 661 tests and package verification. Physical scrolling in a short DSH window remains an owner check.
- `[x] 4.1`: Prepared both release notes and manual checklists. Compared the approved scenarios with source and tests. The compiled client test with mock DSH slots switches EN/RU/EN without new requests. Component tests retranslate account and model errors without losing input and catalog errors without retry. Release verifier passed; local package contains 21 expected files. No live DSH result is claimed.

- `[x] 5.1`: pnpm demo-openai-hub runs the real footer, controller and forms with an in-memory remote. Vite build, loopback HTTP entry and module requests, and demo integration test passed (themes, width selector, locale, add, reset, rename and models; no fetch). Not a live browser measurement.

- `[x] 5.4`: New account fields validate on change or submit, including generated IDs. Editing validates immediately. Three failing cases reproduced the issue before the fix; all 73 UI tests passed afterwards. Updated both guides.

- `[x] 5.3`: UsageCache uses the bundled DSH resolveDshHome() helper. Verified host build and 56 tests including default resolution without writes, temporary DSH_HOME, isolation, deletion, restart and junction rejection. Left legacy files untouched.

- `[x] 5.2`: Compared compiled panel CSS with the reference. Restored 98/72 x 4 bars, 20px rings, 605/535/360/285px container rules, spacing, actions and palette. Independent UX review led to stricter demo measurements for wrapping and edge alignment. Compiled CSS and component regressions, root fix/check/build and 668 tests passed. No real browser measurements were available.

- `[x] 5.5`: Separate offline docs/backlog/files/dsh-8-hints.html opens Add with Core Tooltip and InfoIcon beside labels. Verified focus and pointer events on both fields in Add and Rename, empty submission and visible ID warning in the standalone DOM. Original reference and production fields unchanged.

- `[x] 5.7`: Built the offline 559.11px proposal. Verified compiled container rules, RU/EN demo data, five width controls and the extra Home limit in DOM tests. Browser geometry and owner approval are pending.

- `[x] 5.8`: Shipped the 540px container boundary in Hub and the source demo. Tested the built CSS, 539/540/760 width controls, locale and optional second limit. The demo measures the footer without the outer frame.

- `[x] 5.6`: Core Tooltip and InfoIcon in both forms. Verified RU/EN hover, focus, errors and ID warning. Rebuilt the offline panel from source without preview overrides. pnpm fix (including check), build, 671 tests, release verification and archive inspection passed.

- `[x] 5.9`: Centered metrics at 540px and above, restored the Core Add button and made the demo compare horizontal margins. Built CSS and button classes checked in 74 tests; no browser measurement.

- `[x] 5.10`: Add alone marks provider ID with a red star and native required attribute. Verified both languages, Rename and delayed errors. Checked the error color rule in the offline demo and package, and added the missing narrow left edge check. Build, check and 681 tests passed.

## 4. Current State and Open Tasks
- **Status:** archived on 2026-12-13 (22/22 tasks complete)
- The standalone Hub demo uses a black tooltip with white text in both themes. The gray background came from its local shell aliases, not Core.
- No open implementation tasks. Browser layout and installed DSH remain unverified.

## 5. Next Step for Resuming Agent
- Owner requested archiving DSH-8 after syncing six added and three modified Hub requirements. DSH-9 remains active for live overlay verification.
