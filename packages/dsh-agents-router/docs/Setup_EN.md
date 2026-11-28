# Installation and commands

Requires DSH `0.2.2-rc.5` or later.

In DSH Desktop, open **Plugins**, select **Add plugin**, and paste:

```text
github:BlindGazer/DSH#path:packages/dsh-agents-router
```

For a CLI-managed profile such as `web`, run:

```powershell
dsh plugin --profile web add github:BlindGazer/DSH#path:packages/dsh-agents-router
```

To install from a local checkout, run `pnpm install` and `pnpm build` at the repository root. Use the absolute path to `packages/dsh-agents-router` instead of the `github:...` reference.

## Shared instruction directory

1. Create a trusted directory outside the project. For a smoke test, add an `agents.md` with recognizable text and a `dsh/agents-router.json` containing `{}`. Add `rules` and `skills` as needed.
2. In the router project settings, select `absolute`, enter the full directory path, select `strict`, and save. No local `agents` directory is needed. Check the configured and resolved paths in Diagnostics and look for `agents.md` in the rule catalog.
3. Select `merge` to include the supported project sources. For example, configured `front/rules/rule.md` replaces project `.cursor/rules/front-rule.mdc` because both use the key `front-rule`. Rules with distinct keys remain.
4. Rename the test directory and refresh Diagnostics: expect `instructions-root-unavailable`, with no fallback to project instructions. Restore its name and refresh again without saving.

Areas and rule paths match files in the workspace. In agent context, `@workspace/` and unprefixed relative paths refer to the workspace; `@instructions/` refers to the instruction source. These are not file tool syntax. Invoke skills by name.

In both modes the router follows symlinks and junctions when reading instructions, even outside both roots. Use only trusted directories. Built-in tool permissions remain unchanged. To switch back, choose `relative`, enter a workspace-relative path such as `agents`, and save.

## Development

Run these commands from the package directory:

| Command | Purpose |
| --- | --- |
| `pnpm build` | Build the host and client. |
| `pnpm build:host` / `pnpm build:client` | Build only the host or client. |
| `pnpm test` / `pnpm test:watch` | Run tests once or on file changes. |
| `pnpm verify` | Check release artifacts. |
| `pnpm check` | Build the package, run tests, and check release artifacts. |
