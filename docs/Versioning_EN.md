# Versioning and releasing DSH packages

[Русский](Versioning.md)

Packages are published on [GitHub Releases](https://github.com/BlindGazer/DSH/releases), not npm. Locally, all packages share the version in the [root manifest](../package.json). Record `git rev-parse HEAD` as well: different builds can have the same number. For [local installation](README_EN.md#dsh-desktop), use the package directory containing the built `lib/`. Do not commit `lib/`.

## PR checks

Before opening a PR, prepare a [note](#changelog). In a clean checkout run `pnpm install --frozen-lockfile`, `pnpm version:sync --check`, `pnpm check`, `pnpm build`, `pnpm test` and `pnpm verify` in order. Tests and release verification need fresh `lib/` output. Skipping GitHub Actions jobs does not waive local checks of changed scripts.

[PR validation](../.github/workflows/pr-validation.yml) compares all changes from the merge base to the branch tip before installing dependencies. Moving a file counts as a deletion and an addition. The entire PR matters even if the last commit only changes text.

| PR contents | GitHub Actions jobs | Release |
| --- | --- | --- |
| Only documentation, scripts or both | Check changed paths, labels and applicable notes and explain the skip. No build dependency installation, tests, build or packaging | No waiting for archives, rebuild on merge or publication |
| Code, package tests, resources, manifests, dependencies, project settings or an unrecognized path | Static checks, build, tests and package checks, even alongside documentation | Normal release rules |
| Project changes with `release:skip` | All four jobs still run | Neither preview nor stable release |

Documentation includes Markdown, material in `docs/` and `openspec/`, and instructions in `agents/`. Scripts cover `scripts/`, `packages/*/scripts/` and `.github/workflows/`. An executable project example is not documentation just because of its directory name. If the full change set cannot be confirmed, do not treat this as a successful skip or publish packages.

### Reading the Actions graph

In `PR #N: pull_request`, open **Проверка изменений** (change checks). Its summary explains whether a build is needed and why. **Обновление описания** (description update) edits only the notes block of an internal PR in a separate `PR #N: pull_request_target` run. Its success does not replace code validation.

1. **Статические проверки** (encoding, TypeScript types without emitting files, Oxlint, Biome and dependencies) and **Сборка** (build) run independently.
2. After a successful build, **Тесты** (tests) and **Проверка пакетов** (package checks) run in parallel. The latter checks entry points, dependencies, tree-shaking and file contents. Both jobs receive the same `lib/` output. This is an internal artifact, not a release.
3. **Упаковка** (packaging) creates `.tgz` files only for publication and only after all checks pass. **Публикация** (publication) independently checks whether archives are needed before downloading them for GitHub Releases. For a preview after a partial rerun, rerun all PR validation jobs: results from different attempts cannot be combined.

The common jobs use the same names and order before and after merge. Shared actions handle [project setup](../scripts/release-project/action.yml) and [packaging](../scripts/release-pack/action.yml). Each job has its own status. Combine independent operations only if measurements under identical conditions show a time reduction of more than 20%.

## Release tooling and permissions

Use a dedicated OpenSpec change and a separate PR from current `main` with `release:skip` from the start for release tooling. Do not bump the version. If both plugins and release tooling change, split the PR: a combined release is not allowed. Merge the automation first with the owner's approval, then update the dependent branch from `main`.

Version calculation, packaging, archive verification and publication use one revision of `main`, not tools from a proposed merge. A base change requires fresh validation. PR sources, dependencies and tests run without write access. Jobs with `contents: write` treat outputs as data and do not run PR code. A separate job updates the description with `pull-requests: write`.

**GitHub limitation.** If the target commit adds or changes `.github/workflows/` files relative to `main`, [creating](https://docs.github.com/en/rest/releases/releases#create-a-release) or [updating](https://docs.github.com/en/rest/releases/releases#update-a-release) a release may require `Workflows: write`. The built-in `GITHUB_TOKEN` cannot receive that permission. Do not add secrets, expand access or bypass protection. If the branch is behind, update it from `main`. Stop if `merge_group` is required: the workflow does not support GitHub's merge queue.

**First run.** Before merging, check how the automation currently on `main` handled the tooling PR: the old publisher may expect old archives even with `release:skip`. Do not remove the label to bypass an error. Neither this run nor local tests exercise the new workflow on GitHub. After an approved merge, verify that no packages were published and no version changed. Check skipped jobs on a new run. Fix or roll back via a separate `release:skip` PR without rewriting published versions.

## Versions and labels

**In source.** Only for release-bearing changes, the agent checks versions against current `origin/main` when merging it into the working branch and as the final task of the change. Update stale versions in the root manifest and every package even without a Git conflict. Never bump a correct version again. Further version edits after task completion belong to the owner. `pnpm version:sync --check` verifies consistency without writing.

**At publication.** The latest stable [GitHub Release](https://github.com/BlindGazer/DSH/releases/latest) and the label on the PR into `main` determine the version, not local manifests. Drafts and previews do not count. If there is no stable release, stop rather than guessing a version. Example starting at `1.1.2`:

| PR label | Result |
| --- | --- |
| No release label | `patch`: `1.1.3` |
| `release:minor` | `1.2.0` |
| `release:major` | `2.0.0` |
| `release:skip` | No version bump or publication; notes are optional |

Multiple release labels block publication. Wait for fresh validation after changing labels, even without a new commit. For a combined PR, keep notes separate and select one label for the largest compatibility impact. Nested PR labels do not accumulate. Automation changes versions only in a temporary packaging copy, never creating commits or writing versions to branches.

## Preview release

For an internal PR from `feature/` or `bugfix/` into `main` without a skip, wait for full validation and [publication](../.github/workflows/pr-preview.yml). Forks do not receive previews. The tag is the lowercase branch name after the prefix. The release title matches the version in all packages. Example from `1.1.2` without a release label:

| Branch | Tag | Version |
| --- | --- | --- |
| `feature/DSH-0.4.0` | `dsh-0.4.0` | `1.1.3-dsh-0.4.0` |
| `feature/dsh-unused-code` | `dsh-unused-code` | `1.1.3-dsh-unused-code` |
| `bugfix/router` | `router` | `1.1.3-router` |

PR, run and attempt numbers are not part of the URL or version. On a new commit the publisher checks the full set of archives and updates the same release in place. URLs stay the same and the tag points to the verified commit. Failed builds and stale runs do not replace the previous release. Never move someone else's tag or disable protection to update an immutable release.

File replacement is not atomic: some downloads may be unavailable after an interruption. Retry publication for the current successful run. If labels, base or stable version changed, wait for fresh full validation. To rebuild, rerun **all jobs** of the current validation: checks and packaging must pass in the same attempt.

## Replacing the old URL

After rollout, update PR #10's branch from `main` only with the owner's permission. Keep `pr-10` until the replacement is confirmed. Check the new tag `dsh-0.4.0`, version, description and every download, including [OpenAI Hub](https://github.com/BlindGazer/DSH/releases/download/dsh-0.4.0/dsh-openai-hub.tgz). Only then may automation remove the old `pr-10` release and tag after confirming that they belong to PR #10. On failure, keep the old URL and stop the transition.

## Stable release and recovery

The [stable release workflow](../.github/workflows/release.yml) handles PRs merged directly into `main`. For merge, squash and rebase, use the actual update range on `main`, not a count of PR commits. Direct `push` events and indirectly closed PRs produce no releases. The tag without `v` points directly to the merge result (`merge_commit_sha`), not a later tip. To verify, substitute the required version: `git fetch origin tag 1.1.3`, `git rev-parse refs/tags/1.1.3`. Check the RU/EN notes and all archives in **Assets**.

**Расчёт версии** (version calculation) selects a version without writing it. Packaging applies the version to a temporary copy. After publication is confirmed, **Очистка** (cleanup) independently rechecks the stable release. The summary shows whether the preview, its assets and tag were deleted or why deletion was skipped.

Publications run sequentially. The previous PR's labels at merge time count: editing labels after closing neither cancels nor triggers a release. If the previous release is incomplete, retry it first. Do not publish manually in parallel. Retrying requires no separate branch, repository variables or new merge.

Before removing an old URL or preview, automation checks each archive through the API and the public install URL without a token. When retrying cleanup it also checks that stable assets were uploaded no later than publication. If verification fails, do not replace assets manually: review the release with the owner.

1. **Failure before publication, draft or partial upload.** Leave the preview and tag in place. Fix the cause. In Actions, open the original **Стабильный выпуск** run for this merge and [rerun all jobs](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs). Do not move an occupied tag or manually increment the version. If ownership is unclear or the original run is unavailable, stop and reconcile with the owner.
2. **Failure after publication.** Rerunning the original workflow verifies the tag, availability of the stable release, notes and full archive set for that merge. After confirmation, only cleanup remains, without rebuilding or incrementing the version. If even one archive is unavailable, the preview stays in place.
3. **Closing without merging, retargeting away from `main` or merging with `release:skip`.** [Cleanup](../.github/workflows/pr-cleanup.yml) does not wait for a stable release but rechecks PR state and ownership of the release and tag. Adding the label alone never deletes anything. After reopening a PR, a successful full check without a skip can recreate the preview.

## Changelog

For each independent OpenSpec change, add one regular UTF-8 file named `docs/changes/<change-id>.md`. Use lowercase ASCII letters, digits and hyphens before the extension. See the [sample note](changes/dsh-11-release-automation.md). Edit that file until merge. After merge, keep it unchanged and use a unique suffix on a new file for follow-up work. The shared changelog is no longer used. Do not reset it.

Each file needs both sections in the order shown below, at least one `### ` heading per section and at least one non-empty single-line `- ` bullet per heading. Blank lines are allowed. Do not include other lines or reserved markers. With `release:skip`, the file is optional but any supplied notes still undergo validation.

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

Validation compares the base with the proposed merge and checks new files against the PR head. To run locally, use full SHAs: `node scripts/release-notes.ts <base> <merge> <head> <patch|minor|major|skip>`. To check the actual range after merging, pass only the two SHAs immediately before and after the update to `main`, not the current branch tip.

The generator sorts paths in ASCII order. Within each language it groups identical case-sensitive headings after trimming surrounding whitespace, in order of first appearance. Bullets retain file and line order, including duplicates. The combined PR author reviews the meaning and translation. If the description is too long, shorten the notes: validation never truncates the text.

### PR description

Do not use the reserved `<!-- dsh-notes:` prefix in manual text, even in code samples. Close code fences before the notes. If the PR base lags behind `main` or GitHub is still computing a test merge, the job retries a limited number of times. A persistent mismatch leaves the description unchanged. Resolve merge conflicts first; if the delay is temporary, rerun the latest description update.

The trusted `pull_request_target` job checks notes from Git objects without checking out PR code or waiting for the build. Forks receive validation only. On an internal PR, the generated block is appended between `<!-- dsh-notes:start -->` and `<!-- dsh-notes:end -->`. Keep manual text outside the block. With `release:skip` and no new notes, only the block is removed.

For damaged boundaries, save a copy of the description. Keep one pair in the order shown, each marker on its own unindented line outside quotes, lists and code. Move manual text outside the pair and remove stray markers. After saving, wait for `PR #N: pull_request_target` for that PR. If needed, rerun its latest applicable attempt, not `PR #N: pull_request`, which skips the description job.

Writes are serialized per PR. Before writing, the job checks the current attempt, PR state, labels, SHAs and latest body. Its own edit using the built-in token does not trigger a loop. **Wait for the block to update before editing manually:** GitHub [does not guarantee conditional writes](https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api#use-conditional-requests) for [PR updates](https://docs.github.com/en/rest/pulls/pulls#update-a-pull-request). A save between the final read and `PATCH` can be lost even if the response matches. In that case, recover the text from the PR edit history.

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
