# Features and Architecture

## What the plugin does

The DeepSeek Harness plugin loads project instructions according to configured rules. For example, you can assign React rules to `src/front/` and OpenSpec rules to `openspec/`.

## How it works

1. When an agent is created, the plugin binds the session to the project root (`cwd`).
2. It discovers rules (`.md` and `.mdc`) and skills (`SKILL.md`) in the selected sources.
3. It reads areas from the instructions directory and selects rules using the current workset paths and the rule conditions.
4. It passes area hints (`areas`) and selected rules (`rules`) to the agent as separate contexts.
5. It makes project skills available to invoke through DSH. Mentioning a keyword does not invoke a skill.

## File operation checks

Before the first file call, Router checks paths across the batch, including additions, updates, deletions and both sides of each move in `apply_patch`. If new rules apply, the agent receives them and must reconsider the batch. File calls do not run if parsing or target resolution fails.

Router accounts for restored working directories and links. After approval, Router rechecks read targets before dispatch and write targets when the filesystem requests permission to modify them. If the path has changed, the agent must reconsider the operation. Do not place `change_host`, `enter_worktree` or `exit_worktree` between file calls in one batch: Router stops the file calls because it cannot predict the final directory. Paths on another machine are resolved there and do not enter the local workset. Inside `run_code`, Router checks each individual patch in full. It does not undo earlier commands.

## Responsibility areas

Define areas in `dsh/agents-router.json` under the instructions root (`agents/` by default). Area paths refer to the project, not the instructions directory. Example with optional keywords:

```json
{
  "areas": {
    "front": {
      "path": "src/front/",
      "keywords": ["front", "javascript", "react"]
    },
    "front/admin": {
      "path": "src/front/admin/"
    },
    "back": {
      "path": ["src/api/", "src/core/"],
      "enabled": true
    }
  }
}
```

`keywords` help the agent find the relevant area but do not activate rules. Areas can be nested (`front` and `front/admin`).

## How rules are selected

- Unconditional global rules are included even when the workset is empty.
- Filtered rules are selected by path. Rule conditions can include and exclude patterns.
- An area rule needs a workset path that matches the rule, the area, and all its parent areas. The area and its parents must be available and enabled.

To apply a rule to `src/` but not to `src/ClientApp/`, add this YAML front matter at the start of the rule file:

```yaml
---
paths:
  - src/
  - "!src/ClientApp/"
---
```

## Soft token budget

The plugin estimates instruction size and reports when it exceeds `tokenBudget` (32,000 tokens by default). This budget does not limit which instructions are loaded.

## Instruction isolation

Both rules are off by default. In project settings, enter one name per line and enable either or both rules. They require a valid `dsh/agents-router.json` in the discovery directory. If it is missing or invalid, Router shows a warning and these rules do not restrict reads.

If a verified directory temporarily disappears, exclusions remain in effect when you resume the same session with unchanged settings. If an access error prevents Router from checking rules, it stops the project file-call batch until access is restored.

Examples for `relative` mode:

- For files in the project root, enter names such as `AGENTS.md`. Its replacement is `agents/AGENTS.md`. Nested files such as `src/AGENTS.md` are unaffected.
- For root directories, enter names such as `.cursor` and `.claude`. Both `.cursor/rules/example.mdc` and `.claude/rules/example.mdc` map to `agents/rules/example.mdc`.

Router tells the agent which path to use in advance. If the agent still requests the original via `read`, including inside `run_code`, Router denies the call before reading and suggests a checked path. In `relative` mode, replacements live under `agents/` in the project root, even if discovery uses another directory. In `absolute` mode, Router looks for replacements in the configured instructions directory. If a replacement is missing or a link escapes the replacement directory, Router explains the denial without falling back to the original.

The agent requests the replacement in a separate `read` call. The suggestion itself adds no path to the workset. For each request, Router tracks both the requested path and the link target, even if the link already points to the replacement. DSH checks permissions again and returns the requested lines. Writes and edits keep their original paths. This rule covers local `read`, not access through a terminal or another machine.

Router excludes selected files and directories when collecting rules, even without a replacement. It also filters new workspace instruction sections from DSH. In `merge`, Router skips its copy when it can confirm that DSH already supplies the current file in full. Different files with identical text remain separate.

**After changing isolation settings, save them and start a new session.** Previously loaded instructions may remain in the old session's history cards, model requests and compaction summaries. Restoring a session does not clear its history.

A hard link to the matching original is not a replacement. For example, if `.cursor/rules/example.mdc` and `agents/rules/example.mdc` are hard links to the same file, Router neither loads it as a rule nor allows reading it as a replacement.

## Skill selection

An external directory does not give a skill priority over a global skill with the same name. Rule precedence in `merge` does not apply to skills.

In an active project session, an enabled skill in `agents/` takes precedence over a global skill and other Router sources with the same name. Area names include a prefix, for example `front-review`. The selected skill's `user-invocable` and `disable-model-invocation` settings apply. A denied invocation does not fall back to another copy.

Router's own catalog skips skills and commands in excluded directories, even when there are no replacements. Router offers a single additional skill if the global DSH catalog and current preset do not already provide the name. If multiple additional copies compete without a unique `agents/` replacement, Router leaves the native result unchanged. For example, DSH does not search `.claude/` and `.codex/` by default, so a name shared by both may be unavailable.

If you exclude `.agents/` before creating a chat, DSH can still discover a skill in `.agents/skills/`. In the new chat with the standard preset, Router hides that copy from the first `/` menu and blocks it for both `/name` and the `skill` tool. If `agents/` has no replacement, a global skill with the same name remains available under its own invocation settings.

If the same skill exists in `.dsh/skills/`, `.agents/skills/` and the global directory, excluding only `.dsh/` leaves the `.agents/skills/` copy in effect. Router uses the current chat's preset sources even when another chat already uses a newer revision of that preset.

**Start a new chat after changing isolation settings.** In DSH 0.3.0-rc.1, the `/` menu caches a separate list for each chat. The previous chat may retain old descriptions and preview links. Selecting a menu item inserts the name, not the contents. When you send it, DSH checks the current skill and its invocation settings.

If you add or remove a skill file without changing isolation settings, refresh the Router catalog in the active chat. In Web, reload the page to update a previously opened `/` menu. You do not need to restart DSH.

## Diagnostics

- In the session, open **Router** > **Memory and Workset** > **Connected rules** to see the active rules.
- Use the **Diagnostics** tab to see which rules would apply to a path without adding it to the workset.
- If a skill folder has no `SKILL.md`, Router skips that skill. The log warning shows a project-relative path such as `agents/skills/review`. Open **Diagnostics** for the full path and details.

## Audit log

The routing event log is available on the **Log and Project** tab. Logging requires both switches: `globalLogging` (**Global logging (master switch)**) and `projectLogging` (**Logging for this project**).

On the **Log and Project** tab, click **Delete session logs**. This clears only the current session's log. Other sessions' logs and your logging settings stay unchanged.

**Before saving:** `globalLogging=false` stops logging and deletes Router logs for all projects. Saving `projectLogging=false` stops logging and deletes logs for the current project only.

To pause logging for the project without deleting its history, leave both switches on, clear all checkboxes under **Logged categories**, and click **Save project settings**. To resume, select the categories you want and save the settings again.

## Project settings

In the session, open **Router** > **Log and Project** > **Current project settings**:

- `resolverMode` - project-relative path (`relative`, the default) or fully qualified path (`absolute`).
- `instructionsRoot` - instructions root (defaults to `agents` in `relative` mode).
- `discoveryMode` - configured source only (`strict`), combined sources (`merge`, the default), or fallback discovery (`fallback`, only in `relative` mode).
- `rulesFolder` - rules folder (`rules`).
- `skillsFolder` - skills folder (`skills`).
- `mainFile` - main instruction file (`agents.md`).
- `tokenBudget` - soft token budget.
- `projectLogging` - project logging.
- `redirectRootInstructionFiles` - deny reads of selected root instruction files.
- `redirectInstructionDirectories` - deny reads from selected root directories.
- `logCategories` - log categories (events, workset, rules diff, preflight).

## Global settings

The interface language follows the DSH setting.

- `theme` - theme (`auto`, `dark`, `light`).
- `pollingIntervalMs` - polling interval (2000, 3000, 5000, 10000).
- `globalLogging` - global logging.

## Tech stack

The host runs in Cordis. The interface uses React, builds use Vite, and tests use Vitest. The `yaml` library reads rule metadata.

## Architecture

Three-layer modular architecture:

- `src/shared/` - models, constants, validators, localization (no Node.js or React).
- `src/host/` - server logic: rule discovery, selection, isolation, owner-only `/api/agents-router` API. Revealing a rule in the file manager requires `desktopFiles` support. The tab, rules and settings also work without it.
- `src/client/` - React UI: settings, router panel, diagnostics, catalog, memory.

Both `host` and `client` use modules from `shared`. The host does not import client code or React.
