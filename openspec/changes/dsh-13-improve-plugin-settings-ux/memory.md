# Session Memory: dsh-13-improve-plugin-settings-ux

## 1. Initial Command and Goal
- **User Command:** Record missed DSH-13 issues, check for other gaps, show before/after icons for approval and explain how to prevent premature acceptance.
- **Goal:** Reconcile settings entry points, Workspace actions and visual evidence with the owner's report. Add a designer-first section for notification behavior and scenarios. Planning only, no implementation or profile changes.

## 2. Clarifications and Decisions
- **Decision:** The owner updated Logger and withdrew the Logger finding. Do not reopen it.
- **Decision:** Hub must show the same account settings on its plugin page and in Models. Match the containing surface in each location. This supersedes the old U2 restriction on new entry points.
- **Q:** Approve icon groups 01-06 in [the comparison](icons-review.png), preserving host commands and order? -> **A:** Yes, all six. Implementation remains open, do not ask again.
- **Decision:** One bottom-right notification above dialogs, tooltips above it. Show source, status icon, copy and dismiss icons, one message. Auto-dismiss by default. No ordinary save or VS Code launch success, one result per manual model catalog refresh.
- **Q:** Accept the [R4 direction and event table](notifications.md), including 5/10 second visible lifetimes and exceptions? -> **A:** Yes, approved on 2026-12-29 for all 18 event groups. Success/info: 5 s, warning/error: 10 s. Pause during interaction or when hidden. Manual dismissal for Logger errors and clipboard failure. Do not ask again about these decisions.
- **Decision:** The owner approved demo-first acceptance. Map requirements to tasks and testable scenarios. Extend standard demos to use product registrations, components and transitions. Record actual reference vs demo measurements. Live DSH checks are exceptional and need prior permission. No general hash or rebuild gate, no project rule changes.
- **Decision:** Remove the Router storage investigation from DSH-13, not a completed task. Deferred to [backlog item 6](../../backlog/BACKLOG.md#L45). Client notification scenarios R1-R2 and approved icons remain in scope.

## 3. Progress and Completed Tasks
- `[x] 0.1-0.4`: R3.1 planning and review recorded in prior history. No new approval inferred.
- `[x] 1.1-1.2, 2.1-2.4, 3.1-3.2`: Historical checks, not acceptance of the current build. See `git show ca9d5a0:openspec/changes/dsh-13-improve-plugin-settings-ux/memory.md`. The journal was removed by merge `0fb48e3`; this summary does not replace the earlier evidence.
- Follow-up: compared owner screenshots, R3.1, source, tests, historical review scope, live slot registrations and installed vs local client hashes. See [findings](review.md). No new browser acceptance or full test run.
- Two design reviews checked notification events and layout. The [R4 reference](mockups/notification-r4.png) is approved. The interactive mockup still uses R3.1 notifications. The old Core test expects a top switch on focus overlap.

## 4. Current State and Open Tasks
- **Status:** planning. The owner will start implementation in a new session. Begin with section 5 in [tasks](tasks.md). Existing item numbers retained.
- `[ ] 5.1-5.3`: Designer updates [interactive scenes](mockups/index.html) to match approved R4, maps all 18 event groups to scenes and demo coverage, then presents the interactive result for final approval. Record its link and checks before product work.
- `[ ] 5.4-5.6`: Core Notification, NotificationHost, queue, modal and tooltip placement, visible-time tracking, copy fallback, tests and demo.
- `[ ] 5.7-5.11`: Apply approved event decisions in Workspace, Hub, Proxy, Router and Logger. Test both required and absent notifications in standard demos.
- `[ ] 4.1`: Implement approved groups 01-06 including Workspace demo menu keys, gear icons and Proxy hints.
- `[ ] 4.2`: Remove VS Code launch success, check command count and errors in useVscodeWorkflow. Reappearance after dismissal remains unverified.
- `[ ] 4.3-4.5`: Hub page registration, shared editor, scoped surface and spacing including Proxy, initial load and retry.
- `[ ] 4.7`: Run final checks after section 5 and 4.1-4.5, fill in scenario evidence in review.md.

## 5. Next Step for Resuming Agent
- On the owner's apply request, read the current OpenSpec context, notifications.md and review.md, then start 5.1. At 5.3 request approval of the updated interactive scenes only. Continue with 5.4-5.11 and 4.1-4.5 after that approval; finish with 4.7. Preserve unrelated working tree and index changes.
