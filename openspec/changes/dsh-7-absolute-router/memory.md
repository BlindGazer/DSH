# Session Memory: dsh-7-absolute-router

## 1. Initial Command and Goal
- **User Command:** `/openspec-apply dsh-7-absolute-router`.
- **Goal:** Deliver the approved change after all plan and Definition of Done checks. No intermediate review; ask only for decisions on blockers.

## 2. Clarifications and Decisions
- **Decision:** The workspace remains the rule matching base. The instruction source is selected per workspace and does not grant new tool permissions.
- **Decision:** Keep the DSH-11 denial and separate read. Only configured discovery and skill loading trust external link targets. Apply the DSH-7 deltas after DSH-11.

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
- `[x] 5.2`: Original pre-migration acceptance passed (547 tests in 96 files).
- `[x] 6.1`: Two independent reviews and disk reproductions identified gaps after the merge. Updated all three deltas. Merge commit 53a12d1 keeps the original conflict resolutions separate from the review fixes.
- `[x] 6.2`: Settings round-trip and independent workspace storage covered by store tests.
- `[x] 6.3-6.4`: Preserve session isolation across fallback and resume. Fail preflight on root access errors, not ENOENT.
- `[x] 6.5`: Reject mapped hard links during discovery and independent reads, including external replacements. Router tests passed.
- `[x] 6.6`: Updated both guides. Strict OpenSpec validation, root fix/check/build/test (1165 tests in 121 files) and Router release verification passed.
- `[x] 6.7`: Reproduced and fixed canonical junction reads and invalid fallback configuration. Covered root listing errors and single path segments.

## 4. Current State and Open Tasks
- **Status:** ready-for-review
- **Open Tasks:** none.

## 5. Next Step for Resuming Agent
- Review the DSH-7 follow-up against 53a12d1. Do not archive or modify the live DSH profile without a request.
