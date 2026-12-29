# Session Memory: dsh-15-separate-test-suites

## 1. Initial Command and Goal
- **User Command:** "Record the proposed separation in DSH-15 and prepare the artifacts and requirements properly."
- **Goal:** Define identical local and CI unit/integration selection and share real UI scenarios between standard manual demos and automated integration tests without running the demos in tests. Planning only.

## 2. Clarifications and Decisions
- **Q:** Approve the original unit/integration split? -> **A:** The owner asked whether all integrations should use fully functional demos instead.
- **Q:** Use a shared environment rather than testing the demo itself? -> **A:** The owner asked to record this revised design in DSH-15.
- **Decision:** Per-package in-process `testing/` supplies fresh synthetic inputs and real components. Demo controls and Vitest assertions are separate consumers. No standalone integration service. Host, Git, filesystem, CLI and built-client tests need no demo.
- **Decision:** Use two Vitest projects, package directories and an integration filename marker for scripts. `pnpm test` remains the full run. Do not infer classification from the DOM, file extension or existing names.
- **Decision:** Separate release automation change and non-publishing PR from current `main` first. Include protected script tests there. DSH-15 only consumes its contract. No branch, PR, merge, version bump or publication authorized.

## 3. Progress and Completed Tasks
- Planning artifacts created. No implementation tasks completed. Existing staged edits on `feature/dsh-13-ux` predate this plan; do not include or revert them.
- The CSS failure came from building demos in static dependency verification, not Vitest. The observed 1924 vs 1808 test counts describe an earlier comparison only. Rebuild the coverage map for the actual implementation revision.

## 4. Current State and Open Tasks
- **Status:** ready-for-review
- **Open Tasks:**
  - `[ ] 1.1`: Confirm owner-merged automation prerequisite against `design.md` section 4 and `scripts/pr-changes.ts`.
  - `[ ] 1.2`: Map package, script, demo and example cases before migration.
  - `[ ] 2.1`: Extract Proxy Provider `testing/` from shared test fixtures and verify cleanup.
  - `[ ] 2.2`: Connect Proxy demo and direct tests; cover both draft entry points.
  - `[ ] 2.3`: Check dependency boundaries in source and `scripts/verify-code-sharing.ts`.
  - `[ ] 3.1`: Separate Core gallery controls and component/notification tests.
  - `[ ] 3.2`: Migrate Router polling and save handoff; keep example data inert.
  - `[ ] 3.3`: Migrate Hub login recovery and notifications.
  - `[ ] 3.4`: Migrate Logger retries, drafts and focus behavior.
  - `[ ] 3.5`: Migrate Workspace Manager permissions and session retries.
  - `[ ] 4.1`: Classify remaining package tests including Logger Core; split mixed files.
  - `[ ] 4.2`: Classify non-release `scripts/` tests without touching release tooling.
  - `[ ] 4.3`: Update Vitest configs, `package.json` and both READMEs; remove `localDemoTests`.
  - `[ ] 4.4`: Check discovery parity, disjointness and completeness without demos or network.
  - `[ ] 4.5`: Verify `scripts/run-vitest.ts` argument safety, errors and `.temp/tests/` isolation.
  - `[ ] 5.1`: Run repository checks, verify coverage map, package contents and versions.
  - `[ ] 5.2`: Verify the two-step automation handoff without publishing.
  - `[ ] 5.3`: Write bilingual release notes after verification and validate OpenSpec.
  - `[ ] 5.4`: Obtain independent review and repeat checks and review after fixes.

## 5. Next Step for Resuming Agent
- Wait for an explicit implementation request. Then load the apply-change skill, run `openspec instructions apply --change dsh-15-separate-test-suites --json`, read all context files and confirm task 1.1 before dependent work. If the prerequisite is missing, stop and report it; do not create the separate change or branch implicitly.
