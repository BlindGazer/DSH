# Session Memory: dsh-13-stable-draft-visibility

## 1. Initial Command and Goal
- **User Command:** Fix the stable release failure on a dedicated pipeline branch, push it and open a PR without merging.
- **Goal:** Handle a newly created draft missing from the GitHub list without duplicating writes or relaxing ownership checks.

## 2. Clarifications and Decisions
- **Q:** Create pipeline/dsh-13-stable-draft-visibility from current main? -> **A:** Yes.
- **Decision:** Use a separate worktree at .worktrees/dsh-13-stable-draft-visibility based on d5e9511. Leave unrelated UX changes untouched. No release, version changes or merge.
- **Decision:** Use the ID from the creation response for the entire upload batch. No reads between uploads. Check the draft by ID and reconcile all upload responses once before publishing. No retries or delays.

## 3. Progress and Completed Tasks
- Diagnosed run 52172544281: merge SHA confirmed; immediate list lookup failed after draft creation. Updated draft checks and covered delayed visibility, conflicts, changed ownership and HTTP errors.

## 4. Current State and Open Tasks
- **Status:** Implementation and local review complete. Build packages before testing in a fresh checkout.

## 5. Next Step for Resuming Agent
- Leave the pull request for maintainer review. Do not merge or publish a release.
