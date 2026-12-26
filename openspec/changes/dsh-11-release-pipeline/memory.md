# Session Memory: dsh-11-release-pipeline

## 1. Initial Command and Goal
- **User Command:** Fix release automation first, separately from the DSH 0.4 migration. Skip GitHub tests and builds for script-only and documentation-only PRs.
- **Goal:** Make publication use trusted main tooling and the requested branch URLs. Merge automation separately without releasing packages.

## 2. Clarifications and Decisions
- **Q:** Bootstrap and journal? -> **A:** No service branch, stored hashes, repository variables or extra credentials. GitHub Releases is the published version source.
- **Q:** Version selection? -> **A:** Default patch, minor/major labels, release:skip suppresses both releases. Check project changes even with skip. Filter the whole PR independently of labels.
- **Q:** Who updates sources? -> **A:** Agent uses origin/main at the end of release-bearing changes and after integrating main if stale. Owner handles later corrections. CI creates no commits, including snapshot commits.
- **Q:** Preview identity and updates? -> **A:** Branch suffix only. Keep the release and URLs, update assets and tag after success. No PR/run suffix. Keep pr-10 until the replacement works.
- **Q:** Cleanup? -> **A:** Only after stable success for normal merges. Clean on unmerged close or skip merge. Recreate on successful reopen.
- **Q:** Trust and rollout? -> **A:** Release tooling from main, PR code read-only. Document workflow permission limits. Separate OpenSpec change and release:skip PR first, then refresh PR #10. No GitHub actions authorized by planning.

## 3. Progress and Completed Tasks
- Planning only. Prior audit: stable 1.1.2, preview pr-10, manual stable run missing DSH_RELEASE_BASE_SHA. No implementation tasks completed.

## 4. Current State and Open Tasks
- **Status:** planning
- **Open Tasks:**
  - `[ ] 1.1-1.3`: workflow job selection and no-artifact paths.
  - `[ ] 2.1-2.3`: main tooling, package policy and labels.
  - `[ ] 3.1-3.3`: preview names, in-place updates and pr-10 transition.
  - `[ ] 4.1-4.3`: stable publication, retries and cleanup without ledger or snapshot.
  - `[ ] 5.1-5.2`: local checks and independent review. Do not bump versions here.

## 5. Next Step for Resuming Agent
- Wait for an explicit apply request. Use an isolated change based on current main, not PR #10. Run `openspec instructions apply --change dsh-11-release-pipeline --json` and read all context files. Do not include migration artifacts in the automation PR.
