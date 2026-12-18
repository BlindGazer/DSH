# Features

## Linked directories

In the sidebar, open the `...` menu next to a workspace and choose **Edit** to change its title or link directories. The built-in DSH **Rename** action only changes the workspace title, not the folder on disk. For each directory, enter an absolute path on the DSH Host, an alias, and an optional description. Turn on **Read only** if needed.

In the global plugin settings, **Read-only protection** is on by default. It blocks writes to marked directories through the built-in DSH tools (`write`, `edit`, `write_file`, `edit_file`) and checks canonical paths, including symbolic link targets. If the primary directory is inside a linked parent directory, the parent's flag does not apply within the primary directory. The same checks apply to tools with a machine prefix, such as `remote_apply_patch`. This protection does not change OS permissions or restrict arbitrary processes.

If the saved directory list is damaged or unavailable, protection blocks both individual edits and entire patches. Chat stays available. Restore `storages/addir.json` in the DSH home directory or restore access to it, then retry. No restart is required. A new profile works without the file.

For `apply_patch`, the plugin checks additions, edits, deletions and both ends of each move before the first write. The DSH filesystem on the selected machine handles paths such as `~/` according to its own rules. Relative paths use the current execution directory, not the original project root. New files are checked against their nearest existing parent. A single protected or unverifiable target blocks the entire patch. RC1 does not map local linked directories to a remote execution host, so a read-only link blocks both individual remote edits and remote patches, even if the path appears writable. Allowed patches still go through normal DSH checks. Rollback is not guaranteed after an I/O failure once writes have started.

Changing the working directory does not rebind `addir_list`, `addir_add` or `addir_remove` to a different project. `addir_remove` unlinks a directory only in the current session. Other sessions keep the link, and read-only protection set in the editor still applies in the current session. Use an absolute path to write to a linked directory. If the active worktree disappears, DSH tries to return to the original directory. The plugin checks the destination again and refuses the write if recovery fails.

## Git worktrees

Choose **New worktree session** from the `...` menu. You can create a branch from a local or remote-tracking branch, use a free local branch or create one tracking an origin branch with no local counterpart, or select an existing worktree from the same repository. The original session stays unchanged, and uncommitted changes are not copied.

By default, the plugin creates worktrees under `.worktrees` in the workspace directory. You can change the base path. When creating a worktree in the default location, the plugin adds `/.worktrees/` to `.gitignore` if Git does not already ignore that directory.

Before deleting a worktree, move important files that Git ignores elsewhere: they do not block removal and may be lost. Uncommitted changes and untracked files that Git does not ignore do block removal.

**Delete worktree** is available in the main workspace menu when additional worktrees exist. Select a worktree by branch and path. You can also request a branch merge and deletion in the dialog.

**Archiving and removal.** If you created the worktree with **New worktree session** in Workspace Manager, archiving that session leaves the directory and branch in place. To remove the directory, choose **Delete worktree** separately and confirm. The branch is kept by default.

The built-in DSH service follows different rules. When you archive the session that created a worktree, DSH may remove its clean checkout if no other unarchived session needs it. The branch and commits remain, but ignored files can be lost. To keep these checkouts too, turn on `retainOnArchive` in the built-in service settings. Opening an existing worktree in Workspace Manager does not change which service created it.

## VS Code

If **Open in VS Code** is enabled in the plugin settings, the action is available in the workspace menu. VS Code opens on the DSH Host, so install it on that machine.

## Stack and structure

- `src/shared/`: TypeScript models and constants.
- `src/host/`: Cordis plugin, directory management, path checks, and Git operations.
- `src/client/`: React menus and dialogs. Vite builds the package and Vitest runs the tests.
