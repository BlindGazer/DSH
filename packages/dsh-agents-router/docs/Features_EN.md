# Features and Architecture

## What the plugin does

The DeepSeek Harness plugin loads project instructions according to configured rules. For example, you can assign React rules to `src/front/` and OpenSpec rules to `openspec/`.

## How it works

1. When an agent is created, the plugin binds the session to the project root (`cwd`).
2. It scans the project and discovers rules (`.md`) and skills (`SKILL.md`).
3. It reads areas from `agents/dsh/agents-router.json` and selects rules using the current workset paths and the rule conditions.
4. It passes area hints (`areas`) and selected rules (`rules`) to the agent as separate contexts.
5. It makes project skills available to invoke through DSH. Mentioning a keyword does not invoke a skill.

## File operation checks

Before the first file call, Router checks paths across the batch, including additions, updates, deletions and both sides of each move in `apply_patch`. If new rules apply, the agent receives them and must reconsider the batch. File calls do not run if parsing or target resolution fails.

Router accounts for restored working directories and links. After approval, Router rechecks read targets before dispatch and write targets when the filesystem requests permission to modify them. If the path has changed, the agent must reconsider the operation. Do not place `change_host`, `enter_worktree` or `exit_worktree` between file calls in one batch: Router stops the file calls because it cannot predict the final directory. Paths on another machine are resolved there and do not enter the local workset. Inside `run_code`, Router checks each individual patch in full. It does not undo earlier commands.

## Responsibility areas

Areas are defined in `agents/dsh/agents-router.json`. Each area has paths and optional keywords:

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

- For files in the project root, enter names such as `AGENTS.md`. Its replacement is `agents/AGENTS.md`. Nested files such as `src/AGENTS.md` are unaffected.
- For root directories, enter names such as `.cursor` and `.claude`. Both `.cursor/rules/example.mdc` and `.claude/rules/example.mdc` map to `agents/rules/example.mdc`.

Router tells the agent which path to use in advance. If the agent still requests the original via `read`, including inside `run_code`, Router denies the call before reading and suggests a checked path relative to the project root. Replacements always live under `agents/`, even if discovery uses another directory. If a replacement is missing or a link escapes the allowed directory, Router explains the denial without falling back to the original.

The agent requests the replacement in a separate `read` call. The suggestion itself adds no path to the workset. For each request, Router tracks both the requested path and the link target, even if the link already points to the replacement. DSH checks permissions again and returns the requested lines. Writes and edits keep their original paths. This rule covers local `read`, not access through a terminal or another machine.

Router excludes selected files and directories when collecting rules, even without a replacement. It also filters new workspace instruction sections from DSH. In `merge`, Router skips its copy when it can confirm that DSH already supplies the current file in full. Different files with identical text remain separate.

When DSH retries a request within the same step, Router in `merge` mode waits for DSH to finish preparing the retry, including any deferred history compaction. It then checks the selected rules against the updated history and adds only missing instructions. Router never schedules a retry itself and skips the update if preparation fails, the turn is cancelled or the plugin is disabled.

**After changing isolation settings, save them and start a new session.** Previously loaded instructions may remain in the old session's history cards, model requests and compaction summaries. Restoring a session does not clear its history.

## Skill selection

In an active project session, an enabled skill in `agents/` takes precedence over a global skill and other Router sources with the same name. Area names include a prefix, for example `front-review`. The selected skill's `user-invocable` and `disable-model-invocation` settings apply. A denied invocation does not fall back to another copy.

Router's own catalog skips skills and commands in excluded directories, even when there are no replacements. Router offers a single additional skill if the global DSH catalog and current preset do not already provide the name. If multiple additional copies compete without a unique `agents/` replacement, Router leaves the native result unchanged. For example, DSH does not search `.claude/` and `.codex/` by default, so a name shared by both may be unavailable.

If you exclude `.agents/` before creating a chat, DSH can still discover a skill in `.agents/skills/`. In the new chat with the standard preset, Router hides that copy from the first `/` menu and blocks it for both `/name` and the `skill` tool. If `agents/` has no replacement, a global skill with the same name remains available under its own invocation settings.

If the same skill exists in `.dsh/skills/`, `.agents/skills/` and the global directory, excluding only `.dsh/` leaves the `.agents/skills/` copy in effect. Router uses the current chat's preset sources even when another chat already uses a newer revision of that preset.

**Start a new chat after changing isolation settings.** In DSH 0.3.0-rc.1, the `/` menu caches a separate list for each chat. The previous chat may retain old descriptions and preview links. Selecting a menu item inserts the name, not the contents. When you send it, DSH checks the current skill and its invocation settings.

If you add or remove a skill file without changing isolation settings, refresh the Router catalog in the active chat. In Web, reload the page to update a previously opened `/` menu. You do not need to restart DSH.

## Diagnostics

- In the session, open **Router** > **Memory and Workset** > **Connected rules** to see the active rules.
- Use the **Diagnostics** tab to see which rules would apply to a path without adding it to the workset. For global rules with path filters, the explanation shows whether the path matched or which pattern excluded it.
- If a skill folder has no `SKILL.md`, Router skips that skill. The log warning shows a project-relative path such as `agents/skills/review`. Open **Diagnostics** for the full path and details.

## Audit log

The routing event log is available on the **Log and Project** tab. Logging requires both switches: `globalLogging` (**Global logging**) and `projectLogging` (**Logging for this project**).

On the **Log and Project** tab, click **Delete session logs**. This clears only the current session's log. Other sessions' logs and your logging settings stay unchanged.

**Before saving:** `globalLogging=false` stops logging and deletes Router logs for all projects. Saving `projectLogging=false` stops logging and deletes logs for the current project only.

To pause logging for the project without deleting its history, leave both switches on, clear all checkboxes under **Logged categories**, and click **Save project settings**. To resume, select the categories you want and save the settings again.

## Project settings

In the session, open **Router** > **Log and Project** > **Current project settings**:

- `instructionsRoot` - instructions root (`agents`).
- `discoveryMode` - discovery mode (`strict`, `fallback`, `merge`).
- `rulesFolder` - rules folder (`rules`).
- `skillsFolder` - skills folder (`skills`).
- `mainFile` - main instruction file (`agents.md`).
- `tokenBudget` - soft token budget.
- `projectLogging` - project logging.
- `redirectRootInstructionFiles` - deny reads of selected root instruction files.
- `redirectInstructionDirectories` - deny reads from selected root directories.
- `logCategories` - log categories (events, workset, rules diff, preflight).

## Global settings

Open **Settings** on the Agents Router page. The gear in the component actions or Router header focuses the theme selector, or **Retry** if loading failed. If the page is hidden, the dialog uses its existing draft and keeps any save in progress. Closing the dialog leaves the draft on the page.

If the page is not open, the gear opens a standalone dialog. The close button or Escape discards its unsaved edits and returns focus to the gear.

- `theme` - follow DSH (`auto`), dark (`dark`) or light (`light`). Changing the DSH language keeps your edits.
- `pollingIntervalMs` - 2, 3, 5 or 10 seconds (2000, 3000, 5000, 10000 ms). Polling runs only when the memory tab is open and visible.
- `globalLogging` - global logging. **Saving with logging turned off deletes logs for all projects.**

**Reset defaults** only edits the draft: DSH theme, 3 seconds, logging off. Select **Save** to apply it. Fields, buttons and dialog dismissal are disabled during the write.

After a successful save, the page button reads **Saved** until your next edit or reset. If settings are open in a dialog, it closes and focus returns to the gear that opened it. Neither resetting the draft nor saving successfully produces a notification.

Select **Retry** after a load failure. A failed save keeps the dialog open and preserves your edits. Check the connection and select **Save** again. You can copy the error text from the notification.

## Tech stack

The host runs in Cordis. The interface uses React, builds use Vite, and tests use Vitest. The `yaml` library reads rule metadata.

## Architecture

Three-layer modular architecture:

- `src/shared/` - models, constants, validators, localization (no Node.js or React).
- `src/host/` - server logic: rule discovery, selection, isolation, owner-only `/api/agents-router` API. Revealing a rule in the file manager requires `desktopFiles` support. The tab, rules and settings also work without it.
- `src/client/` - React UI: settings, router panel, diagnostics, catalog, memory.

Both `host` and `client` use modules from `shared`. The host does not import client code or React.
