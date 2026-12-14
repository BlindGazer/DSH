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

On DSH `0.3.0-rc.1`, do not rely on redirection to protect file contents. You can configure replacements under `agents/` for root files (`AGENTS.md` and others) and directories (`.cursor`, `.claude`), but the read fails if the arguments property is read-only.

DSH can store the original text in session events. Resuming an older session can send that text to the model again. In `merge` mode, allowed instructions may appear twice.

## Diagnostics

- In the session, open **Router** > **Memory and Workset** > **Connected rules** to see the active rules.
- Use the **Diagnostics** tab to see which rules would apply to a path without adding it to the workset.

## Audit log

The routing event log is available on the **Log and Project** tab. Logging requires both switches: `globalLogging` (**Global logging (master switch)**) and `projectLogging` (**Logging for this project**).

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
- `redirectRootInstructionFiles` - redirect root instruction files.
- `redirectInstructionDirectories` - redirect instruction directories.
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
