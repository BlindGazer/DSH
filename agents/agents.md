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
- For OpenAI Hub model updates, check the account catalog refresh and dynamic `client_version` first. Distinguish bundled metadata from DSH transport support before changing dependencies. See [model updates](/packages/dsh-openai-hub/docs/Features_EN.md#when-a-new-model-is-released).
- Perform commit, amend, push, and PR operations only at a person's explicit request (exception: when closing a completed item in OpenSpec `tasks.md`, the agent commits the stage through the [commit](/agents/skills/commit/SKILL.md) skill). Do not bypass hooks or force-push to `main` or `master`.
- For local testing, install plugins directly from their repository directories as documented. Do not create archives for automated or manual checks, including handoffs to the owner. Only package a release when explicitly requested or when the task specifically tests the release archive itself.
- Run `pnpm fix` and `pnpm check` for code validation and automatic fixes instead of manual formatting.

## Release automation

- Change CI workflows and release pipeline scripts in a separate OpenSpec change and a separate PR to `main` with `release:skip`. Merge it first, without a version bump, Pre-release or Release. Do not bundle plugin changes. Integrate the updated `main` into dependent branches before continuing.
- Use release tooling from `main`. Build and test PR code without write access. Never grant extra permissions to publish a PR that changes workflow definitions. CI must not create or modify commits. Get published versions from GitHub Releases.
- For release-bearing work, base source versions on `origin/main`. When merging it into an active branch, update stale package versions even without a Git conflict. Never double-bump. After all tasks are closed, further version edits belong to the owner.
- In GitHub Actions, skip tests and builds only when the entire PR changes scripts or documentation alone or together. Keep full checks for project changes even with `release:skip`. This does not waive local verification of changed automation.

## Changelog

- After verification, use [changelog-update](/agents/skills/changelog-update/SKILL.md) for one bilingual `docs/changes/<change-id>.md` per independent OpenSpec change. Never reset a shared changelog or edit, rename or delete notes already in `main`.
- Combine PRs only at the owner's explicit request. Keep their files separate and review the [combined notes](/docs/Versioning_EN.md#changelog) in both languages. The PR merged directly into `main` determines the type of the single release. `release:skip` makes notes optional and skips both preview and stable publication, not the applicable PR checks.

## Language and reports

- Follow the rules in [human-communication](/agents/rules/human-communication.md) and [no-fancy-symbols](/agents/rules/no-fancy-symbols.md).
