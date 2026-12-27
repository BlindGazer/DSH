# Versioning and releasing DSH packages

[Русский](Versioning.md) | [Project lifecycle and GitHub Actions mockups](Lifecycle_EN.md)

> Both workflows are implemented on this branch. GitHub Actions validation after deployment to `main` is still pending.

## Prepare packages

All packages share the version from the [root manifest](../package.json). Before releasing, compare it with current `origin/main` and the [latest stable release](https://github.com/BlindGazer/DSH/releases/latest). Do not bump an already correct version. To select a new number, edit the root `version` field manually and run `pnpm version:sync --sync-only`. This copies the selected version into the package manifests without another bump.

In a clean checkout run `pnpm install --frozen-lockfile`, `pnpm version:sync --check`, `pnpm check`, `pnpm build`, `pnpm test` and `pnpm verify` in order. The version check is read-only. Tests and content checks need fresh build output in `lib/`. Do not commit it.

## Release tooling and permissions

Use a dedicated OpenSpec change and a separate pull request from current `main` for release automation. Do not mix automation changes with package changes. Under the approved rules, a `pipeline/*` branch cannot publish. For automation changes on `feature/*` or `bugfix/*`, apply `release:skip` from the start.

[Project setup](../scripts/release-project/action.yml) and [packaging](../scripts/release-pack/action.yml) use trusted tools. Version calculation, packaging, archive verification and publication must use one revision of `main`. A base change requires fresh validation. Never run proposed code, including code from archives, with write access.

On Linux with Docker, run `node scripts/release-project/isolation-test.ts` from the root of a trusted checkout. Check that the sample error command appears as plain text. This tests container restrictions, not the entire GitHub Actions workflow. If Docker is unavailable, do not run the proposed branch directly on the runner.

Changes to `.github/workflows/` relative to `main` may require `Workflows: write` for publication. The built-in `GITHUB_TOKEN` cannot receive that permission. Do not add secrets or bypass protection. If the branch is behind, update it from `main`. Stop if `merge_group` is required: GitHub's merge queue is not supported.

## Verify a release and recover from failures

Packages are published on [GitHub Releases](https://github.com/BlindGazer/DSH/releases), not npm. Check the tag, bilingual notes and all `.tgz` files under **Assets**. For a stable release compare the tagged commit with the merge result (`merge_commit_sha`). For example, for `1.1.3` run `git fetch origin tag 1.1.3` and `git rev-parse refs/tags/1.1.3^{commit}`. For a preview such as `1.1.3-dsh-0.4.0`, check the commit tagged `dsh-0.4.0`.

- **Stale checks.** If the commit, base or release label changed, do not publish old archives. If the base changed, update the branch from `main`. If only the label changed, [rerun all jobs](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs) of the latest run. Checks and packaging must pass in the same attempt.
- **Draft or partial upload.** Do not delete the tag or replace files manually. Resolve the cause, retry the original run and verify the complete set of archives. If ownership cannot be confirmed, stop and check the state with the owner.
- **Published release with incomplete cleanup.** On retry, verify the number, commit, notes and each archive through the API and its public URL without a token. Once confirmed, complete only the cleanup, without a rebuild or another version bump.

If an unchanged version prevented publication, rerunning the same commit cannot fix it. [Raise the version in a separate change](Lifecycle_EN.md#release-changes-that-have-already-merged).

## Changelog

For each independent OpenSpec change with release notes, add one regular UTF-8 file named `docs/changes/<change-id>.md`. Use lowercase ASCII letters, digits and hyphens before the extension. See the [sample note](changes/dsh-11-release-automation.md). Edit that file until merge. After merge, keep it unchanged and use a unique suffix on a new file for follow-up work. The shared changelog is no longer used. Do not reset it.

Each file needs both sections in the order shown below, at least one `### ` heading per section and at least one non-empty single-line `- ` bullet per heading. Blank lines are allowed. Do not include other lines or reserved markers. With `release:skip`, the file is optional but any supplied notes still undergo validation. A version-only change that releases accumulated notes needs no new note.

Write text rather than nested Markdown blocks. Use inline links and backticks for code. Do not start a bullet with an opening code fence or a `[name]:` reference definition. HTML tags, comments, list markers and separators alone do not count as bullet text. Structural validation does not replace reviewing the rendered result on GitHub.

```markdown
## Русский

### Совместимость
- Для установки плагинов требуется DSH `>=0.3.0-rc.5`.

### Workspace Manager — защита каталогов
- В подключённых каталогах только для чтения инструменты `edit` и `apply_patch` блокируются независимо от Agents Router.

### OpenAI Hub и Logger — диагностика ошибок и защита данных
- OpenAI Hub показывает в чате исходное сообщение провайдера без маскирования, даже если Logger не установлен. Если описания нет, отображается HTTP-статус.
- Logger автоматически маскирует распознанные секреты в журнале. Обязательные правила защиты данных доступны в глобальных настройках.

## English

### Compatibility
- Installing the plugins requires DSH `>=0.3.0-rc.5`.

### Workspace Manager — Directory Protection
- Linked read-only directories now block `edit` and `apply_patch` independently of Agents Router.

### OpenAI Hub and Logger — Error Diagnostics and Data Protection
- OpenAI Hub displays the original, unmasked provider error in chat even without Logger. If no description is available, it shows the HTTP status instead.
- Logger automatically masks recognizable secrets in logs. Mandatory data protection rules are available in global settings.
```

The generator sorts paths in ASCII order. Within each language it groups identical case-sensitive headings after trimming surrounding whitespace, in order of first appearance. Bullets retain file and line order, including duplicates. The combined PR author reviews the meaning and translation. If the description is too long, shorten the notes: validation never truncates the text.

### Pull request description

Do not use the reserved `<!-- dsh-notes:` prefix in manual text, even in code samples. Close code fences before the notes. If the PR base lags behind `main` or GitHub is still computing a test merge, the job retries a limited number of times. A persistent mismatch leaves the description unchanged. Resolve merge conflicts first; if the delay is temporary, rerun the latest Pre-release workflow.

On an internal PR, the generated block is appended between `<!-- dsh-notes:start -->` and `<!-- dsh-notes:end -->`. Keep manual text outside the block. With `release:skip` and no new notes, only the block is removed.

Writes are serialized per PR. Before writing, the job checks the current attempt, PR state, labels, SHAs and latest body. **Wait for the block to update before editing manually:** GitHub [does not guarantee conditional writes](https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api#use-conditional-requests) for [PR updates](https://docs.github.com/en/rest/pulls/pulls#update-a-pull-request). A save between the final read and `PATCH` can be lost even if the response matches. In that case, recover the text from the PR edit history.

## Choose a DSH install reference

Use the `.tgz` from the release's **Assets**. GitHub's **Source code** archives are not installable packages. If the required `.tgz` is missing, [build and install the package locally](README_EN.md#dsh-desktop).

| What to install | Example URL |
| --- | --- |
| Latest stable release | `https://github.com/BlindGazer/DSH/releases/latest/download/dsh-agents-router.tgz` |
| Specific stable release or rollback | `https://github.com/BlindGazer/DSH/releases/download/1.1.2/dsh-agents-router.tgz` |
| Agents Router from `feature/DSH-0.4.0` | `https://github.com/BlindGazer/DSH/releases/download/dsh-0.4.0/dsh-agents-router.tgz` |
| OpenAI Hub from `feature/DSH-0.4.0` | `https://github.com/BlindGazer/DSH/releases/download/dsh-0.4.0/dsh-openai-hub.tgz` |

`latest` selects the latest stable release at install time but does not enable automatic updates. URLs illustrate the format, not the availability of any particular build. Check the tagged commit before downloading and the version on the plugin card after installation. To roll back, install a compatible stable release by its exact URL.

In DSH Desktop, open **Plugins** > **Add plugin**, paste the full URL without quotes, select **Install**, and then select **Enable now**. Restart if DSH prompts you. Example for the separate `web` CLI profile:

```powershell
dsh plugin --profile web add 'https://github.com/BlindGazer/DSH/releases/download/1.1.2/dsh-agents-router.tgz'
```
