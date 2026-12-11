# Examples in DSH

## Workspace menu

The `...` button in the sidebar opens the workspace actions menu, where you can manage linked directories.

![Workspace menu actions](../assets/workspace-menu-actions.png)

_Workspace actions menu (the `...` button in the sidebar)._

## Directory editor

In the editor, enter the path, alias, and description for a linked directory. To restrict writes, turn on **Read only**. In the global plugin settings, **Read-only protection** is on by default and blocks writes through the built-in DSH file tools. If the primary directory is inside a linked directory, the parent's flag does not apply within the primary directory. This does not change OS permissions or restrict arbitrary processes.

![Workspace source folders editor](../assets/workspace-source-folders-editor.png)

## Session on a separate branch

In the repository workspace menu, choose **New worktree session**. For a separate task, create a new branch from the local branch you want to start from and open a session in the new worktree. Uncommitted changes stay in the source checkout.

Before deletion, move important files that Git ignores elsewhere: they may be lost. Uncommitted changes and untracked files that Git does not ignore block removal. After checking the worktree, choose **Delete worktree** in the main workspace menu.
