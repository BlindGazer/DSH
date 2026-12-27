# Upgrading from DSH 0.3.0-rc.5 to 0.4.0-rc.1

[Русский](Migration.md) | [Installation](Setup_EN.md)

**Back up your data before starting DSH 0.4 for the first time.** The new Workspace Manager release requires DSH `>=0.4.0-rc.1`. The old DSH cannot read version 3 workspace and schedule stores or session logs containing `environment/change`. If you have already started 0.4, find a pre-upgrade snapshot to roll back. Do not edit version numbers by hand.

## Back up and rehearse recovery

1. Record the DSH and plugin versions and keep the previous builds available. Identify `DSH_HOME`, the profile location and actual storage paths. Stop Desktop, the CLI and any other DSH processes using these stores. Different profiles may share `DSH_HOME`.
2. Copy the DSH home directory, the profile with its settings and any external stores as one set. Check the contents against the table. Restrict access to the copy: it may contain private data. Keep it out of the repository. Back up project files and linked directories separately.

| What to save | What to compare after restoring |
| --- | --- |
| `storages/workspace.json` | Workspace IDs and order, main paths, session ownership, pinned and archived sessions |
| `storages/schedule.json` | Task IDs, status, time and destination, including the old `target.create.cwd` |
| Entire log directory (usually `sessions/`), including all generations and compressed files | Session IDs and log contents |
| `storages/addir.json` | Owner paths, explicit empty lists, linked paths, aliases, descriptions, `addedAt` and `readOnly` |
| Profile directory, including `cordis.patch.yml`, settings and installed package information | Plugin versions and activation, global `enforceReadOnly` protection and permanent links |

For workspaces, schedules or sessions routed to SQLite, save a consistent copy of each database and its companion files, including the WAL if present, instead of the corresponding files. You still need the other items in the table.

Restore the snapshot into a separate empty directory, not over the active profile. Compare the file list, contents and values in the table **before starting 0.4**. Stop if anything differs. Leave the original snapshot untouched. Copied settings can still point to real directories and tasks: do not launch this copy for testing.

## After upgrading

Check the same workspaces, sessions and tasks in 0.4. The previous main path now belongs to the workspace environment. A task with a legacy directory gets a `workspaceId` only if exactly one workspace matches. If the destination is wrong or missing, verify ownership and select the intended workspace in the task settings. Do not infer ownership from a name or path alone.

Check the links and write protection, then repeat after restarting. If a restriction is missing or ownership is ambiguous, avoid writes until resolved. With protection enabled, `readOnly` applies to DSH file tools, not OS permissions or arbitrary shell commands.

## Roll back

Stop 0.4 and save changes since the snapshot separately. Restore the previous DSH and plugin versions and the complete matching data set into empty directories at the original paths. Do not mix log generations or databases from different snapshots. Repeat the checks in the table before starting rc.5, then verify access and task destinations after startup. Later changes will not return automatically.

## Developer check

From the repository root with dependencies installed:

```powershell
node scripts/run-vitest.ts run packages/dsh-workspace-manager/tests/migration/rc5Profile.test.ts
```

The test creates only synthetic data under `.temp/tests/`, restores an independent copy and checks files and permissions. It uses JSON and uncompressed JSONL logs. It does not start DSH or test SQLite or the upgrade to 0.4 itself.

DSH guides: [environments and logs](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.4.0-rc.1/docs/upgrade-guide/v0.4.0-alpha.1/workspace-environment/guide.md), [schedule destinations](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.4.0-rc.1/docs/upgrade-guide/v0.4.0-alpha.1/workspace-identity-by-id/guide.md).
