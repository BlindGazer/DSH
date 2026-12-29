---
description: Automatic package version updates on branch creation and integration of main, owner overrides and pnpm checks.
---

# Package versions

The agent, not CI, bumps versions automatically on internal `feature/*` and `bugfix/*` branches intended for release to `main`, including version-only releases. Determine eligibility from the planned work before changing manifests. Exclude forks, non-publishing work, `release:skip` and docs/scripts-only changes. Respect explicit owner overrides and [Git permissions](/agents/agents.md#branch-pull-request-and-merge-permissions). Routine bumps need no separate approval.

## When to bump

- **Creating an approved branch:** immediately use the current `origin/main` root version as the base. Do not wait for a task or PR.
- **Integrating `main` into the branch:** even without a Git conflict, check for newly integrated stable GitHub releases since creation or the previous integration. Use the latest such release as the base. Without a new stable release, do not bump.

Verify the release and its tagged commit against `origin/main`. Drafts, previews and manifest changes alone do not prove publication. Stop and report an uncertain base.

Compare `major.minor.patch` numerically. If the branch version is at or below the base, bump to the next patch of the base. Preserve a higher branch version, including across merge conflicts. Checkouts, pushes, labels, PRs and task completion never trigger a bump.

## How to update

Run commands from the repository root. Never edit manifest versions by hand.

1. When a bump is due and the root is below the verified base, first run `pnpm version <base> --no-git-tag-version` with that base number.
2. When a bump is due and the root matches the base, run `pnpm version patch --no-git-tag-version` once. Never repeat a successful bump to retry synchronization.
3. After a bump, owner override or conflict resolution, run `pnpm version:sync --sync-only` to copy the root version to all packages.
4. At both events, run `pnpm version:sync --check` and report the result. See [examples](/docs/Versioning_EN.md#branch-versions).

If pnpm reports `ERR_PNPM_UNCLEAN_WORKING_TREE`, recheck the current versions and staged and unstaged changes. Only if no user edits would be overwritten, retry the pending `pnpm version` step with `--no-git-checks` alongside `--no-git-tag-version`. Do not stash, stage or commit unrelated work.
