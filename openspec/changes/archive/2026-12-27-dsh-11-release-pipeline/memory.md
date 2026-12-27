# Session Memory: dsh-11-release-pipeline

## 1. Initial Command and Goal
- **User Command:** Replace DSH-11 release automation requirements with only the current agreements, obtain detailed independent reviews, then implement.
- **Goal:** One preview graph per revision and a separate stable graph. Use manual versions, cumulative notes, recoverable publication and selective cleanup. Keep product migration out of this change.

## 2. Clarifications and Decisions
- **Q:** Workflow names and titles? -> **A:** Pre-release with the source branch, Release with main. No PR prefix, technical IDs or event names in our labels. Keep the approved Russian jobs and both mockups.
- **Q:** New commits and labels? -> **A:** One run on opening even with a label, one per update to the last commit, cancel superseded checks, protect writes. Re-read release:skip on full retry, never publish stale results. No separate description, publishing or cleanup runs.
- **Q:** Branches? -> **A:** Check every branch by full diff. Only internal feature/ and bugfix/ can publish. Other branches need no label. Skip heavy work for docs/scripts only. Full checks for project changes regardless of publication.
- **Q:** Version? -> **A:** Manual root version, all packages in sync; release:skip is the only control label. Unchanged stable number warns before and after merge without blocking. Keep updating the same preview including title, notes, assets and branch tag.
- **Q:** Deferred release? -> **A:** Allow version-only work. Use notes between the previous stable tag commit and releasing merge; current change only for description and preview.
- **Q:** Stable trigger? -> **A:** Never trigger on direct push. Closed without merge may show Skipped, no executed jobs or release. Serialize stable runs.
- **Q:** Cleanup? -> **A:** Later eligible run for closed unmerged requests. On merge without a release keep the preview for manual removal, even after a cumulative release. Only confirmed same-merge publication allows its cleanup. Preserve on failure.
- **Q:** Documentation? -> **A:** Keep RU/EN lifecycle, version guides and original mockups, remove superseded instructions. No product edits or GitHub mutations. Use trusted main tools and no extra credentials.
- **Q:** How to ship the follow-up and archive DSH-11? -> **A:** Sync the release automation specification, archive this change after Home/Astra review, and open and merge a tooling-only pull request after checks. Then update and push the feature branch without merging PR #18.

## 3. Progress and Completed Tasks
- `[x] 1.1`: Four independent reviewers rechecked corrections: permitted paths (policy 40406), cancellation, attempt identity, isolation checks, note matrix, stable boundaries, drafts and branch reuse. Strict validation, all 12 specs, 15 guide tests, 62 links and both mockups passed. No Docker or WSL distribution here.
- `[x] 2.1`: Source version and branch policy, skip label only, explicit sync, read-only default, warning versus invalid version, agent rules. 100 targeted tests passed. Root and all 7 packages unchanged at 1.1.2. Workflow consumers switch in section 3; do not deploy individual stages.
- `[x] 2.2`: Current versus cumulative Git ranges, strict version-only exception, protected history and manual text. Rechecked 109 note and block tests plus 9 packaging tests.
- `[x] 3.1`: Verified historical boundaries, direct merges, skip decisions at merge, queued recovery, drafts and downloads before cleanup. 139 tests including 12 Git histories with simulated API. Five historical releases matched first-parent order. A main change after planning requires a full retry.
- `[x] 3.2`: 56 recovery and cleanup tests. Modeled PR 15 with its empty owned draft, matching annotated tag and note text. Original failure predicate not established. Live releases untouched. Reused names require proven ownership and a closed unmerged request.
- `[x] 3.3`: Verified event, current run, attempt, live labels, parents, targeted cancellation and artifact checks. Rechecked 136 tests across the integrated preview, cleanup, workflow and isolation suites. Only metadata can request cancellation.
- `[x] 3.4`: Two allowed paths, 10 and 8 jobs, one build per attempt, trusted packaging. YAML and 26 shell fragments checked. Local full-lock experiment: 414 entries, 261 Windows packages reused offline after policy-checked fetch. Keep policy checks in the network phase, compare lock bytes before frozen offline install. Linux Docker probe provided, not run. GET confirmed historical 1.1.2.
- `[x] 4.1`: fix, check, build, 1588 tests in 141 files, verify, tree shaking, code sharing, version check, strict change, 12 specs and 62 links passed. Repacked and verified 7 stable and 7 preview archives in disposable copies. Product, versions, configs, migration and historical notes unchanged. Updated RU/EN status and Linux probe instructions.
- `[x] 4.2`: Four independent implementation reviews and rechecks completed without remaining blockers. Fixed safe diagnostics, same-attempt packaging, clean build restoration, cancellation races, label matching, cumulative note length and history, draft ownership and independent cleanup guarded by main. Final local checks: 1612 tests in 141 files, all build and package checks, 14 archives, 27 shell fragments, 60 links, strict change and 12 specs passed. Local PR 15 history gave 1.1.3-dsh-0.4.0 with one current and two cumulative notes.
- Follow-up on Actions 52143645153: if a run reports a queue status, require positive evidence that the exact job for its run, attempt and head is executing. Replace the failing summary-module mock with assertions on observable warning output. Home/Astra found no blockers; the transient API status was not captured. Fix, check, build, 1615 tests, and package verification passed on Windows.

## 4. Current State and Open Tasks
- **Status:** implementation and review complete; ready for archival and the follow-up rollout.
- **Open Tasks:** None for local implementation. No Linux Docker runtime here. Check the new PR #18 run after the tooling merge. The original transient status and the full live queue, cancellation and recovery matrix are not confirmed by local tests.

## 5. Next Step for Resuming Agent
- Use the authorized tooling-only PR to roll out the follow-up. Update the feature branch from main and verify its own run; do not merge PR #18.
