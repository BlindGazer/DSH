# Session Memory: dsh-13-review-dsh-040-rc1

## 1. Initial Command and Goal
- **User Command:** Independently review each migration item, give each agent a useful plan, then review all items together in a separate OpenSpec change.
- **Goal:** Preserve the review evidence and distinguish plan review from future release verification.

## 2. Clarifications and Decisions
- **Decision:** Three reviewers independently assessed the same decisions, including the added M6a. The lead checked sources and cross-plugin consequences. The first pass did not cover public release naming.
- **Q:** Sequence and version task? -> **A:** Verify the release:skip automation change first, then PR #10 on refreshed main. Review-only work must not bump packages. Keep the original findings separate from later evidence.
- **Q:** Workspace permissions UI? -> **A:** Option B, an adjacent workspace menu action, not a second editor or per-folder settings. Added after the first review; verify all three perspectives on M2 tasks 2.6-2.7.

## 3. Progress and Completed Tasks
- `[x] 3.4`: Final local no-go verdict for ee6c93d. Three reviews confirmed the fixes. 1696 tests and 12 specs plus both strict deltas passed. The old release policy rejects the agreed floor. PR 11 remains open; PR 10 is on 521cf00. GitHub confirmation 1.0 remains mandatory.
- `[x] 3.3`: No changes to effective specs, Proxy client or existing Proxy entry checks. DSH-12 6.1-6.4 remain open. Separate unimplemented requirements before any future archive, never sync as accepted.
- `[x] 3.2`: Product ee6c93d: independent clean build matched all 102 files, 1696 tests passed twice, 12/12 installations and six byte-verified restorations, modes, protected writes and four combinations of proxy failure confirmed. Release remains stopped at verify.
- `[x] 3.1`: All reviewers confirmed the 10 decisions on ee6c93df9e1fd9270b2a94b6870598052351a589. Router explanations now agree with selection; interruption test order and dialog accessibility issues resolved. Only Router changed its build fingerprint since 6d2ed58.
- `[x] 2.4`: All three reassessed ten rows on 6d2ed58. Four initial renders passed; owner-only access, native list integrity, stale saves and actual tool denial confirmed. Independent build matched 102 files. Test-only 66c037d also reviewed, both orders pass.
- `[x] 2.3`: Rules reproduced 237 tests, a separate two-owner case, types, loader and modes. All three reviewers independently confirmed stable 1.1.2 at f6d2985 used rc.2, not the rc.5 development floor. Keep DSH-11 separate.
- `[x] 2.2`: Quality reproduced 1695 tests, 102 matching build files, four isolated Host runs and additional interrupted recovery on 8578ce6. All five manifests fail the old policy. No change to release tooling.
- `[x] 2.1`: Skeptic reviewed all ten rows on 8578ce6, 196/196 targeted tests, no-emit checks, two activation cycles and real Git. Dotted keys still work; path-only ownership and early retry refresh are not sufficient.
- `[x] 1.2`: Linked reproducible tests for ownership, same-step retry, 407 isolation and six-file recovery. Real Host profiles used isolated homes, loopback endpoints and synthetic accounts only.
- `[x] 1.1`: Product 8578ce693c6eabc9221b26fcf7ea89365a94364f against 521cf00. Recorded versions, scope and seven build fingerprints. PR 11 open with release:skip, PR 10 still on 521cf00. No approval to integrate, publish or change versions.
- Plan review complete in results.md. The owner subsequently allowed parallel implementation and approved the five-plugin floor >=0.4.0-rc.1. Review local evidence separately from rollout. The GitHub gate stays open.

## 4. Current State and Open Tasks
- **Status:** in-progress
- **Open Tasks:**
  - `[ ] 1.0`: confirm technical rollout and actual refreshed preview.

## 5. Next Step for Resuming Agent
- Use candidate.md for the local no-go decision on ee6c93d. Recheck 1.0 after DSH-11 and separately authorized integration and publication. Repeat affected review for any product changes and record a new decision. Keep post-merge checks separate from pre-merge approval.
