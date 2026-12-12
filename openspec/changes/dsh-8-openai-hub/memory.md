# Session Memory: dsh-8-openai-hub

## 1. Initial Command and Goal
- **User Command:** /openspec-apply-change dsh-8-openai-hub after /backlog-plan, defer item 4.
- **Goal:** Implement and verify Hub items 1, 2, 5, 6 and 8 together.

## 2. Clarifications and Decisions
- **Q:** When should the owner compare the built UI in DSH? -> **A:** Once at the end. Continue implementation and automated tests, leaving visual tasks open until owner verification.
- **Q:** Split Hub UI and data into DSH-8 and DSH-10? -> **A:** No, merge both into DSH-8.
- **Q:** Are model names unique globally or per account? -> **A:** Per account, including disabled rows and original names restored by clearing a field.
- **Q:** Confirm two changes? -> **A:** Also separate account display names from IDs, auto-fill IDs, remove login suffixes and show mockups.
- **Q:** Require unique account names across Hub? -> **A:** Yes.
- **Q:** Approve the proposed mockups and both plans? -> **A:** Yes. Specific validation errors below each affected field only, never separate notifications.
- **Q:** Revise the mockup and DSH-8 design, requirements and memory without implementing the plugin? -> **A:** Yes. Restore Rename with a tooltip explaining both fields. Use a separate modal returning to the same account. No panel heading or count row; show the count in Add account only for multiple accounts.
- **Decision:** Fit the actual panel width, including narrow containers in wide windows. Preview home with both limits and work with weekly only. Derive the displayed limits from data, not account names.
- **Decision:** See design.md for approved layouts. Keep config and routing IDs; display home/Astra. Only initial post-login list loading and explicit list refresh failures notify. Keep the reset count separate from ordinary credits.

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

## 4. Current State and Open Tasks
- **Status:** in-progress
- **Open Tasks:**
  - `[ ] 1.4`: Responsive panel, account titles and count implemented. Fixed stale login success, short form scrolling and keyboard access to quota hints after UX review. Owner visual check pending before commit.
  - `[ ] 2.3`: Fixed actions outside model scroller and documented editing. Tested 60 rows, errors, cancel, save, last enabled model and locking during save. Owner visual check pending.
  - `[ ] 4.1`: verify UI in DSH and prepare bilingual notes.
  - `[ ] 4.2`: repository checks, strict validation and final review.

## 5. Next Step for Resuming Agent
- Prepare release notes and run final review before the single owner check. Leave panel edits unstaged until the owner verifies them in DSH. No profile changes.
