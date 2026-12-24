# Versioning and releasing DSH packages

[Русский](Versioning.md)

All packages share the version in the [root manifest](../package.json). The [GitHub Actions workflow](../.github/workflows/release-tags.yml) builds and verifies all packages, then publishes a separate `.tgz` for each in [GitHub Releases](https://github.com/BlindGazer/DSH/releases). Nothing is published to npm. `pnpm build` generates `lib/` for local installation; these files are not tracked in Git or included in PRs.

## Set up GitHub Actions

[PR validation](../.github/workflows/pr-validation.yml) checks the proposed merge and the head commit before installing dependencies. The [shared build](../.github/workflows/build-packages.yml) runs source analysis in parallel with the build and tests. Packaging downloads the tested `lib/` outputs only after both jobs pass. Archives are transferred as `packages-<run_id>-<run_attempt>`. Validation grants no write permissions to PR code.

Transition only: the legacy job publishing from PR code is disabled. Do not deploy intermediate commits before publication and cleanup are replaced.

Enable GitHub Actions and allow the workflow to create and update the required tags and releases. Release notes do not require CI permission to write to branches or create PRs.

Preview releases from internal branches use repository write access, so allow only trusted contributors to push to those branches. Preview cleanup runs code from `main`. If the workflow is not on `main` during the transition or repository policy blocks cleanup, manually remove only the preview release and tag for the closed or retargeted PR. If tagging a commit that changes workflow files fails with `403`, check the [GitHub token restrictions](https://github.com/orgs/community/discussions/116660).

## Preview a branch

1. Push a `feature/` or `bugfix/` branch to this repository and open a PR into `main`. Do not bump the version just for a preview. PRs from forks and branches in other categories do not get a preview release.
2. Wait for the [PR check](https://github.com/BlindGazer/DSH/actions/workflows/pr-validation.yml) to pass. The preview tag is `<name>-v<version>`. CI removes `feature/` or `bugfix/`, then a leading `dsh-<number>-` task ID, case-insensitively. For example, `feature/dsh-8-improve-usability` with root version `1.0.3` yields `improve-usability-v1.0.3`. Include a name after the task ID. Names without a task ID stay unchanged. The archive is named `<slug>.tgz`, where `slug` is the package directory name.
3. Copy the archive URL from the `Publish packages for the verified PR commit` step log in the `preview` job. After a new commit passes checks, CI updates the archives and notes from that SHA, keeping the same URLs as long as the version in the tag stays the same. The same log shows the SHA. Failed checks leave the previous build and notes available, and a late run for an outdated commit cannot overwrite the new preview. Replacing an archive does not update an installed plugin. CI removes the preview release and tag when the PR closes or is retargeted away from `main`. Do not use preview URLs for long-term installs.

Migrating a preview whose tag includes a task ID changes the URL once. CI removes the old release and tag for that PR only after verifying the new publication or during PR cleanup. If another PR or a manual tag already uses the name, publication stops without overwriting it. Use a distinct branch name after the task ID.

## Publish a stable version

Do not bump the branch version. `pnpm version:sync --check` checks local manifests for consistency without writing. PR labels at merge determine the release type, not commit messages or the local version. For example, starting from the last confirmed stable release `1.1.2`:

| PR label | Result |
| --- | --- |
| No release label | `patch`: `1.1.3` |
| `release:minor` | `1.2.0` |
| `release:major` | `2.0.0` |
| `release:skip` | No stable release. Checks still run, notes are optional, and future builds include the code. |

Other labels do not affect the version. For combined changes, select one label for the largest compatibility impact. Two or three release labels block publication. On a PR without merge conflicts, manually add or remove a label and wait for the new check. No new commit is needed. GitHub does not start this check when a workflow changes labels using the [built-in `GITHUB_TOKEN`](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow#triggering-a-workflow-from-a-workflow).

## Changelog

Keep the bilingual [changelog.md](changelog.md) limited to the current release. CI publishes the entire file. Find past releases in [GitHub Releases](https://github.com/BlindGazer/DSH/releases).

At the start of the first task on a new branch, reset the file to the two language headings once. Do not reset it on a later push or when resuming the task. Before merging, include the verified changelog in the PR with at least one non-empty bullet per language for the entire release, not per task.

Use [changelog-update](../agents/skills/changelog-update/SKILL.md) to select the main user-facing changes. Lead with compatibility only when requirements change. Group related changes by topic, even across products. Describe one outcome and its essential conditions per bullet, without minor edits or how-to instructions. Keep the same facts, section order and bullet order in both languages.

```markdown
## Русский

### Совместимость
- Минимальная поддерживаемая версия DSH повышена с `0.2.2-rc.5` до `0.3.0-rc.2`.

### Workspace Manager — защита каталогов
- В подключённых каталогах только для чтения инструменты `edit` и `apply_patch` блокируются независимо от Agents Router.

### OpenAI Hub и Logger — диагностика ошибок и защита данных
- OpenAI Hub показывает в чате исходное сообщение провайдера без маскирования, даже если Logger не установлен. Если описания нет, отображается HTTP-статус.
- Logger автоматически маскирует распознанные секреты в журнале. Обязательные правила защиты данных доступны в глобальных настройках.

## English

### Compatibility
- The minimum supported DSH version has been raised from `0.2.2-rc.5` to `0.3.0-rc.2`.

### Workspace Manager — Directory Protection
- Linked read-only directories now block `edit` and `apply_patch` independently of Agents Router.

### OpenAI Hub and Logger — Error Diagnostics and Data Protection
- OpenAI Hub displays the original, unmasked provider error in chat even without Logger. If no description is available, it shows the HTTP status instead.
- Logger automatically masks recognizable secrets in logs. Mandatory data protection rules are available in global settings.
```

Before packaging, CI checks the notes in the PR head and the proposed merge commit. To validate committed notes locally, run `node scripts/release-tags.ts check-notes <SHA>`. The prerelease reads the file from the verified PR commit; the stable release reads it from the commit being released on `main`. CI does not edit the notes or create a commit, branch, or PR to clear them.

Normally one PR corresponds to one release. Combine notes from multiple PRs manually only at the owner's explicit request. There is no automatic aggregation.

## Choose a DSH install reference

Use the `.tgz` from the release's **Assets**. GitHub's **Source code** archives are not installable packages. If the required `.tgz` is missing, [build and install the package locally](README_EN.md#dsh-desktop).

| What to install | Example URL for Router |
| --- | --- |
| Latest stable release | `https://github.com/BlindGazer/DSH/releases/latest/download/dsh-agents-router.tgz` |
| Specific stable release or rollback | `https://github.com/BlindGazer/DSH/releases/download/1.0.1/dsh-agents-router.tgz` |
| Latest published build from the `feature/versions-support` PR for `1.0.1` | `https://github.com/BlindGazer/DSH/releases/download/versions-support-v1.0.1/dsh-agents-router.tgz` |

`latest` selects the latest stable release at install time but does not enable automatic updates. For a specific version or a preview, copy the actual URL from the release or the `preview` job log for the PR.

In DSH Desktop, open **Plugins** > **Add plugin**, paste the full URL without quotes, select **Install**, and then select **Enable now**. Restart if DSH prompts you. Example for the separate `web` CLI profile:

```powershell
dsh plugin --profile web add 'https://github.com/BlindGazer/DSH/releases/download/1.0.1/dsh-agents-router.tgz'
```
