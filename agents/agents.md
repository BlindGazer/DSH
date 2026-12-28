# AGENTS

Instructions for AI agents in the DeepSeek Harness (DSH) plugin monorepo.
Packages live under `packages/`. See the [package index](/docs/README_EN.md#packages).

## Rules and skills by area

Global rules are stored in `agents/rules/`; global skills are stored in `agents/skills/`.
Domain rules and skills are automatically loaded by path and keywords through `agents/dsh/agents-router.json`:

- `agents/front/` - client interface (React 19.3, DSH + Google M3 design system, components, hooks, Vitest tests).
- `agents/host/` - plugin server side (Node.js, Cordis, proxy, routing, shared contracts).
- `agents/openspec/` - work with OpenSpec specifications and tasks.

The agent's base role is defined by the active profile and system instructions; no separate ponytail file is used.

## Permanent project boundaries

- Before searching and reading files, account for exclusions in `.agentignore`, if present, and [`.gitignore`](/.gitignore).
- Do not add secrets, keys, tokens, or real connection strings to the repository.
- Keep agent-created scratch files under the repository's `.temp/` and all test data under `.temp/tests/`, including test profiles, caches, logs and subprocess output. Never redirect them outside the repository through tools or links. Resolve paths independently of the working directory, isolate parallel runs and clean up only each run's own files, even on failure.
- This rule does not apply to normal build tools' own outputs, caches or temporary files. Do not change the build pipeline or Vite config loader to isolate agent or test data.
- Make every UI scenario, including settings entry points, transitions and failure states, reproducible on the corresponding standard demo page using real components and synthetic data. A mockup, test or separate environment cannot replace demo coverage. If a required check cannot run in the demo, tell the owner exactly what is missing and why, propose a method and wait for explicit confirmation before proceeding with that check. Never create or run a separate integration environment, even temporarily, without the owner's explicit permission for it.
- For OpenAI Hub model updates, check the account catalog refresh and dynamic `client_version` first. Distinguish bundled metadata from DSH transport support before changing dependencies. See [model updates](/packages/dsh-openai-hub/docs/Features_EN.md#when-a-new-model-is-released).
- Commit, amend, or push only at the user's explicit request (exception: when closing a completed item in OpenSpec `tasks.md`, the agent commits the stage through the [commit](/agents/skills/commit/SKILL.md) skill). Do not bypass Git hooks or force-push to `main` or `master`.
- For local testing, install plugins directly from their repository directories as documented. Do not create archives for automated or manual checks, including handoffs to the owner. Only package a release when explicitly requested or when the task specifically tests the release archive itself.
- Run `pnpm fix` and `pnpm check` for code validation and automatic fixes instead of manual formatting.

## Branch, pull request, and merge permissions

- Before creating any local or remote branch, agree on its exact name with the user and wait for explicit approval of that name. Approval covers only that branch, including when a branch would be created by a worktree tool or a push. Do not create a replacement, temporary, or follow-up branch without its own approval.
- Branch approval and push approval do not authorize opening a pull request. Open or modify a pull request only with separate explicit permission for that operation. If the name, scope, or permitted action is unclear, stop and ask the user directly. Do not infer permission, bypass restrictions, hide actions, or misrepresent what was approved or done.
- Agents must never merge anything into local or remote `main`, even with explicit user approval. Do not update `main` directly, merge via any tool or interface, enable auto-merge, enqueue a merge, or cause it through automation or delegation. Only the human owner performs the merge into `main`. Stop at handoff and wait for the owner's merge before updating dependent branches.

## Release automation

- Change release automation in a separate OpenSpec change from current `main`, without plugin changes or a release. The separate branch and PR require the permissions above. After the human owner merges the automation without a release, dependent branches can be updated from `main`. Only internal `feature/*` and `bugfix/*` can publish, so use `release:skip` from opening for automation on those branches. Other branches such as `pipeline/*` need no label.
- Use trusted `main` tools. Run proposed code only in isolation without credentials or write access. Never grant extra permissions to publish a change to workflow definitions. CI must not create or modify commits. See the [project lifecycle](/docs/Lifecycle_EN.md).
- The owner selects the root version manually. Never infer a bump from labels, a merge or task completion. Use `pnpm version:sync --sync-only` to propagate the selected version and `pnpm version:sync --check` to verify it. An unchanged stable number warns but allows preview updates. Use a version-only change to release accumulated notes.
- In GitHub Actions, skip tests and builds only when the entire PR changes scripts or documentation alone or together. Keep full checks for project changes even with `release:skip`. This does not waive local verification of changed automation.

## Documentation and backlog

- Follow the [documentation standard](/docs/DOCUMENTATION_SPEC.md). Keep `docs/` and READMEs independent of individual changes. Only `docs/changes/` holds release notes. Keep change-specific plans, mockups and reviews in `openspec/changes/<change-id>/`.
- Use the [project backlog](/openspec/backlog/BACKLOG.md) for unplanned work and `openspec/backlog/files/` for its attachments. Follow [backlog-add](/agents/skills/backlog-add/SKILL.md) to record items and [backlog-plan](/agents/skills/backlog-plan/SKILL.md) to plan them.

## Changelog

- After verification, use [changelog-update](/agents/skills/changelog-update/SKILL.md) for one bilingual `docs/changes/<change-id>.md` per independent OpenSpec change. Never edit, rename or delete notes already in `main`.
- Combine PRs only at the owner's explicit request. Keep their files separate. Review the [combined notes](/docs/Versioning_EN.md#changelog) from the previous confirmed stable tag through the exact releasing merge. The preview and request description use only current notes. `release:skip` suppresses both publications, not the applicable checks.

## Language and reports

- Follow the rules in [human-communication](/agents/rules/human-communication.md) and [no-fancy-symbols](/agents/rules/no-fancy-symbols.md).
