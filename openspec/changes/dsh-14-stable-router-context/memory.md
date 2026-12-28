# Session Memory: dsh-14-stable-router-context

## 1. Initial Command and Goal
- **User Command:** Create a separate OpenSpec change to analyze and fix redundant Agents Router context updates.
- **Goal:** Keep file checks and diagnostics accurate without changing the model-facing rules when only matching paths change.

## 2. Clarifications and Decisions
- **Decision:** Modify the router-core path selection requirement explicitly. Keep exact matches in diagnostics, not in the model-facing list. Preserve nested constraints and exclusions.
- **Decision:** Separate 12 path-only updates from 10 Timeline-only updates in the 28 observed snapshots. Do not infer the outgoing token cap or claim that Router caused the two truncated responses.
- **Decision:** Measure cumulative characters in test history, not just the latest snapshot. No DSH, provider, or profile edits.

## 3. Progress and Completed Tasks
- Planning artifacts drafted. No implementation tasks completed, no commits.

## 4. Current State and Open Tasks
- **Status:** ready-for-review
- **Open Tasks:**
  - `[ ] 1.1`: Reproduce path-only and Timeline-only changes using synthetic session data.
  - `[ ] 1.2`: Trace plugin.ts and DSH snapshot assembly; assess stable instruction delivery.
  - `[ ] 2.1`: Separate scope from matched paths in ruleSelector.ts. Keep diagnostics exact.
  - `[ ] 2.2`: Check sessionController.ts and preflightHook.ts against preflight-hook.test.ts.
  - `[ ] 2.3`: Cover restore, compaction, native merge and retry in request-finish.test.ts.
  - `[ ] 3.1`: Compare snapshot counts and section sizes before and after.
  - `[ ] 3.2`: Update bilingual Router feature documentation.
  - `[ ] 3.3`: Validate OpenSpec, versions and repository checks.
  - `[ ] 3.4`: Review against every scenario and rerun affected checks after fixes.

## 5. Next Step for Resuming Agent
- Run strict OpenSpec validation when CLI access is available. Wait for explicit implementation approval before loading apply instructions and starting 1.1. Do not copy real session logs into the repository.
