# Session Memory: dsh-7-absolute-router

## 1. Initial Command and Goal
- **User Command:** `/openspec-apply dsh-7-absolute-router`.
- **Goal:** Deliver the approved change after all plan and Definition of Done checks. No intermediate review; ask only for decisions on blockers.

## 2. Clarifications and Decisions
- **Decision:** The workspace remains the rule matching base. The instruction source is selected per workspace and does not grant new tool permissions.

## 3. Progress and Completed Tasks
- `[x] 1.1`: Legacy and absolute settings tested with temporary store and no local instruction tree.

- `[x] 1.2`: Invalid mode and path combinations leave the sidecar unchanged; missing absolute directories are accepted.
- `[x] 2.1`: separate instruction discovery roots and merge sources.
- `[x] 2.2`: verify linked instructions and named skills.
- `[x] 2.3`: preserve read isolation and route to selected root.
- `[x] 3.1`: verify separate root context.
- `[x] 3.2`: verify workspace relative rule matching.
- `[x] 3.3`: verify unchanged Markdown and tool permissions.
- `[x] 4.1`: add project resolver settings and diagnostics.
- `[x] 4.2`: verify root diagnostics and recovery.
- `[x] 4.3`: verify localized resolver guidance.
- `[x] 5.1`: document external instruction setup and recovery.
- `[x] 5.2`: root fix, check, build, and test passed; 547 tests in 96 files. Router release verification passed.

## 4. Current State and Open Tasks
- **Status:** ready-for-review
- **Open Tasks:** none.

## 5. Next Step for Resuming Agent
- Await review. Do not archive or modify the live DSH profile without a request.
