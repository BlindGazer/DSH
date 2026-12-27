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
- **Q:** Job names and diagnostics? -> **A:** Short Russian operation names only. Reuse approved labels across workflows. Separate build, tests, package checks, publication and cleanup. Combine operations only with a measured time reduction above 20%. Explain the purpose and report actual outcomes except for build, tests and packing.
- **Decision:** Keep individual jobs visible without the reusable workflow prefix. Share preparation and packaging from trusted main. Check the label digest and base on the successful pack step, not the graph label.

## 3. Progress and Completed Tasks
- Apply requested. Worktree feature/dsh-11-pipeline from origin/main abcb3cf. Read-only GitHub check: latest 1.1.2, preview pr-10. No push or merge authorized. Do not start DSH-12.
- `[x] 1.1`: Local Git fixture and path tests passed: merge base, earlier changes, rename, deletion, large and incomplete input.
- `[x] 1.2`: 81 focused tests passed locally. YAML preserves independent notes and label checks, keeps failed metadata visible, and gates packaging separately.
- `[x] 2.2`: 85 archive, policy and version tests passed locally. Both DSH minimum examples, mixed requirements, library boundaries and substituted files checked. Product manifests untouched.
- `[x] 2.3`: Latest, missing, draft, prerelease, wrong tag, label combinations, version sync and both guides checked locally. Imported only the agreed release rules from 521cf00.
- `[x] 3.1`: 87 focused tests passed: literal branch versions and Hub URL, bugfix and second branch, isolated preparation of seven packages, RU/EN examples.
- `[x] 2.1`: 64 tests passed locally, including conflicting Git trees, changed base and read-only build permissions. Pack restores only package inputs and uses main dependencies. Workflow-token limitations documented.
- `[x] 3.2`: 53 local tests passed. Git and REST models check unchanged ID and URL, tag movement, partial replacement, skip, reopen, stale and foreign results.
- `[x] 3.3`: Local GitHub model checked seven downloads and the literal Hub URL, stale state, ownership, failures and repeat cleanup. Live pr-10 was not changed.
- `[x] 4.1`: Local merge, squash and rebase histories produced direct tags and unchanged heads. Direct push and indirect close excluded, read-only plan, no manual setup. Workspace typecheck passed.
- `[x] 4.2`: 119 stable history, draft, confirmation and integration tests passed locally with Git and simulated REST. Partial uploads, hidden draft, occupied tags, two merges and delayed retry covered.
- `[x] 1.3`: 55 local checks cover trusted selection, skipped artifacts, no stable rebuild for light changes, full checks with skip, closing and bilingual instructions.
- `[x] 4.3`: 47 local tests passed for confirmation, unavailable archives, cleanup-only retries, skip, close, base changes, reopen and RU/EN recovery guidance.
- `[x] 5.1`: Fixed one test lint issue. Passed pnpm fix, check, build, test (1525), verify, verify:tree-shaking, verify:code-sharing and version:sync --check. OpenSpec: all 12 specs and strict DSH-11 passed. No package, version or migration diff.
- `[x] 5.2`: Opponent, QA and rules reviews repeated with no blockers. Fixed base selection, mandatory separate skip, merge-time labels, public downloads, nonempty exports and cleanup retries. All local checks repeated: 1540 tests, 12 specs, strict DSH-11, old main bootstrap and seven real archives per example in isolated copies. REST publishing and cleanup simulated only. Owner opened PR #11 from feature/dsh-11-pipeline. Check actual rollout separately.

- Follow-up to 1.2, 4.3 and 5.2: split jobs, summarized decisions and outcomes, updated RU/EN guides and requirements. Three independent reviewers rechecked skip explanations and the shared pre-upload file policy. No blockers. All local checks passed: 1543 tests, 12 specs, strict DSH-11, 56 shell syntax checks, five selection summaries and seven validated archives per version in temporary copies. No package or migration changes. Publishing and deletion tested with local models only.

## 4. Current State and Open Tasks
- **Status:** ready-for-review
- **Open Tasks:** None in the 14 implementation items. Owner authorized committing and pushing this follow-up to feature/dsh-11-pipeline for PR #11, not merging it.

## 5. Next Step for Resuming Agent
- Check PR #11 (release:skip) and its latest run. A skipped packaging job does not verify the dynamic step name returned by GitHub for a full run. Ask separately before merge. Do not start PR #10 or DSH-12 work.
