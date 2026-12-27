# Removing a linked Git worktree

[Features](Features_EN.md) | [Русский](Worktree.md)

Choose **Delete worktree** from the main workspace menu. Check the branch and directory path. The branch is kept by default. Before confirming, move any important files that Git ignores outside the worktree: Git may remove them with the directory. Changes to tracked files and untracked files that Git does not ignore block removal.

## What happens to the workspace

Only the DSH Host owner can perform this action. The server checks the selected worktree, DSH workspace folders and write restrictions, including restrictions from older links whose owner has not yet been confirmed.

- If the worktree has no DSH registration and no other workspace uses its folders, Git removes the worktree. The workspace list stays unchanged.
- If exactly one workspace uses the worktree as its main folder, the server checks that same workspace and its environment again after Git removes the directory. Only then does it remove the registration by ID. DSH keeps the session logs.
- If several workspaces own the worktree, a workspace uses it as an additional folder, or a workspace folder lies inside the worktree, removal stops. It also stops if ownership or restrictions cannot be verified. Review the folders in the built-in DSH editor and check access permissions. Close the removal dialog and select the worktree again.

Git and the DSH registry do not share a transaction. Avoid changing folders or registrations during removal. If Git has already removed the worktree but the workspace association changed, the directory reappeared or registration removal failed, the plugin shows a warning. Check the workspace list and folders in DSH. Do not remove a workspace based only on a matching name or path. If Git cannot safely delete the branch, it keeps the branch and the plugin shows a separate warning.
