# Examples in DSH

## Read-only reference documents

Suppose the main project folder is `C:/work/app` and the reference documents are in `C:/work/docs`.

1. In the sidebar, click `...` next to the project or right-click its name. Choose **Edit workspace**, add `C:/work/docs` and save the changes in DSH.
2. Open the same menu and choose **Folder permissions**. Check that `C:/work/app` is marked **Primary folder**. Turn on **Read only** for `C:/work/docs` and click **Save**.
3. Reopen **Folder permissions**. The switch should still be on. If you see a warning that protection is off, turn on **Read-only protection** under **Settings** > **Linked directories**.
4. Ask the agent to read a reference file. With protection on, `write`, `edit` and `apply_patch` cannot change files in that folder, even in another session of the same workspace. This restriction does not replace OS permissions or block shell commands.

## If the folder list changes

If someone replaces `C:/work/docs` with `C:/work/specs` while you edit permissions, the Host rejects the old list. Choose **Reload permissions** and check the path before applying a new change. The switch does not carry over to a different folder at the same position.

## Session on a separate branch

In the repository workspace menu, choose **New worktree session**. For a separate task, create a new branch from the local branch you want to start from and open a session in the new worktree. Uncommitted changes stay in the source checkout.

Before deletion, move important files that Git ignores elsewhere: they may be lost. Uncommitted changes and untracked files that Git does not ignore block removal. After checking the worktree, choose **Delete worktree** in the main workspace menu.
