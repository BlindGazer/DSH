# Features

## Linked directories

In the sidebar, click `...` or right-click a workspace. Two adjacent commands serve different purposes:

- **Edit workspace** opens the built-in DSH editor. Change the name, add or remove folders, or choose the main folder there. Save those changes first.
- **Folder permissions** lists the saved folders for the selected workspace. Turn **Read only** on or off for additional folders and click **Save**. Reverting all changes disables **Save**. **Cancel** and Escape close the dialog without saving. The primary folder has a label instead of a switch. If it is the only folder, there is nothing to change here.

Under **Settings** > **Linked directories**, configure agent directory tools, directory context and read-only protection for all workspaces. Click **Save** to apply these options.

Saving settings or permissions successfully does not trigger a notification. If a value is rejected, check the switch next to the message. If loading fails, click **Retry** in the form. If saving general settings fails, the draft stays in the form so you can save again. A failed change to the VS Code menu action leaves the switch at its previous value.

Success and info messages stay visible for 5 seconds, warnings and errors for 10 seconds. Hover over the message or focus one of its buttons to pause the timer. Use **More** to view the next message. If copying fails, the text is selected and the message stays until you dismiss it.

Changing the main folder does not clear an existing restriction. If a protected folder becomes the main folder, its flag stays visible. To change it, make the folder an additional folder again in the DSH editor. If a save is not confirmed, the dialog stays open. Check your access, then choose **Reload permissions** to discard the draft and read the saved list and flags from the Host. Check the new paths before reapplying your changes.

### Migrating existing links

Saved links belong to a workspace by ID, not by its name or the session's working directory. If the previous main folder has one verified owner, the plugin transfers the links with their aliases, descriptions and restrictions. They do not automatically become DSH folders. To manage a previously linked folder in the permissions dialog, add it in the DSH editor if it is not listed yet.

If a path matches several workspaces, open **Folder permissions** in the intended workspace. Compare its ID and previous main folder against your [backup](Migration_EN.md). Select the path and click **Confirm ownership**. This separate action assigns the old links to that workspace immediately. Clicking **Cancel** afterwards does not undo the transfer. If you cannot identify the owner, do not confirm. Check the original data first. Existing restrictions remain in effect until the conflict is resolved.

### What protection covers

**Read-only protection** is on by default under **Linked directories**. Turning it off shows a warning in the dialog: flags are saved, but the plugin does not enforce them for file tools. When protection is on, reading remains available and writes through `write`, `edit`, `write_file`, `edit_file` and `apply_patch` are blocked in every session of that workspace. Clearing a flag does not remove other restrictions. Protection follows symbolic link targets, does not change OS permissions and does not limit arbitrary shell commands.

Saved restrictions apply even inside the main folder. Only a temporary read-only link to a parent folder makes an exception inside the workspace's main folder. Changing the working directory does not create this exception.

If the saved directory list is damaged or unavailable, protection blocks both individual edits and entire patches. Chat stays available. Restore `storages/addir.json` in the DSH home directory or restore access to it, then retry. No restart is required. A new profile works without the file.

For `apply_patch`, the plugin checks additions, edits, deletions and both ends of each move before the first write. The DSH filesystem on the selected machine handles paths such as `~/` according to its own rules. Relative paths use the current execution directory, not the original project root. New files are checked against their nearest existing parent. A single protected or unverifiable target blocks the entire patch. RC1 does not map local linked directories to a remote execution host, so a read-only link blocks both individual remote edits and remote patches, even if the path appears writable. Allowed patches still go through normal DSH checks. Rollback is not guaranteed after an I/O failure once writes have started.

Changing the working directory does not rebind `addir_list`, `addir_add` or `addir_remove` to a different workspace. Temporary agent links do not change the DSH folder list. `addir_remove` unlinks a directory only in the current session and does not clear a saved write restriction. Use an absolute path to write to a linked directory. If the active worktree disappears, DSH tries to return to the original directory. The plugin checks the destination again and refuses the write if recovery fails.

## Git worktrees

Choose **New worktree session** from the `...` menu. The original session stays unchanged and uncommitted changes are not copied. Choose one of three modes:

- **New branch**: find a local or remote-tracking source branch and enter a new name.
- **Existing branch**: select a free local branch or track a branch from `origin` with no local counterpart.
- **Open existing worktree**: search by branch or path, select a registered directory and click **Open**.

For the first two modes, use **Browse** or enter an absolute base path. Enter a single folder name, check **Resulting path** and click **Create**. If the worktree is ready but the session failed to open, click **Retry opening**. The plugin reuses the prepared worktree.

By default, the plugin creates worktrees under `.worktrees` in the workspace directory. You can change the base path. When creating a worktree in the default location, the plugin adds `/.worktrees/` to `.gitignore` if Git does not already ignore that directory.

Before deleting a worktree, move important files that Git ignores elsewhere: they do not block removal and may be lost. Uncommitted changes and untracked files that Git does not ignore do block removal.

**Delete worktree** is available in the main workspace menu when additional worktrees exist. Select a worktree by branch and path. You can also request a branch merge and deletion in the dialog. See [Limits and ownership checks](Worktree_EN.md).

After clicking **Delete**, check the notification. If the worktree was removed but cleanup was incomplete, one warning lists what remains, such as the branch and workspace registration. If deletion fails, the dialog keeps your selection. Creating or opening a session shows errors in the dialog and closes it without a notification on success.

**Archiving and removal.** If you created the worktree with **New worktree session** in Workspace Manager, archiving that session leaves the directory and branch in place. To remove the directory, choose **Delete worktree** separately and confirm. The branch is kept by default.

The built-in DSH service follows different rules. When you archive the session that created a worktree, DSH may remove its clean checkout if no other unarchived session needs it. The branch and commits remain, but ignored files can be lost. To keep these checkouts too, turn on `retainOnArchive` in the built-in service settings. Opening an existing worktree in Workspace Manager does not change which service created it.

## VS Code

The **Open in VS Code** switch on the plugin page changes the workspace menu immediately. Install VS Code on the DSH Host. If there are no workspace files, the command opens the folder. A single file opens automatically. If there are several files, select one and click **Open**, or cancel the selection.

A successful launch produces no notification. Switching tabs does not launch VS Code again. To reopen the project, select the command again in the workspace menu.

If the folder or file changed after selection, reopen the menu and select the target again. If the action is disabled, check the switch on the plugin page. If access was denied, check your workspace permissions. You can copy the folder or selected file path with the error message.

## Stack and structure

- `src/shared/`: TypeScript models and constants.
- `src/host/`: Cordis plugin, directory management, path checks, and Git operations.
- `src/client/`: React menus and dialogs. Vite builds the package and Vitest runs the tests.
