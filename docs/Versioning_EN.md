# Versioning and releasing DSH packages

[Русский](Versioning.md)

In a working branch, all packages share the technical version in the [root manifest](../package.json). It does not predict the next release. To install locally, run `pnpm install --frozen-lockfile` and `pnpm build`, then select the [package directory](README_EN.md#dsh-desktop) containing the built `lib/`. Record `git rev-parse HEAD` as well: different builds may have the same number. Do not commit `lib/`. [GitHub Actions](../.github/workflows/build-packages.yml) prepares a separate `.tgz` for each package in [GitHub Releases](https://github.com/BlindGazer/DSH/releases). Nothing is published to npm.

Before opening a PR, add a [note](#changelog). In a clean checkout run `pnpm install --frozen-lockfile`, `pnpm version:sync --check`, `pnpm check`, `pnpm build`, `pnpm test` and `pnpm verify` in order. Tests and release verification need fresh `lib/` output. For a combined PR, keep the files separate and review the combined translation. Choose the release type on the PR targeting `main`. Labels on nested PRs do not accumulate.

## Set up GitHub Actions

[PR validation](../.github/workflows/pr-validation.yml) checks the proposed merge and the head commit before installing dependencies. The [shared build](../.github/workflows/build-packages.yml) runs source analysis in parallel with the build and tests. Packaging downloads the tested `lib/` outputs only after both jobs pass. Archives are transferred as `packages-<run_id>-<run_attempt>`. Validation grants no write permissions to PR code.

### First run and rollback

1. With the owner's approval, use a separate repository to verify the default branch `main`, an existing stable Release with a numeric tag without `v`, and the labels `release:minor`, `release:major`, `release:skip`. If there is no initial Release, do not guess a starting version. Stop legacy publication on `push` before the first merge. Never run both publishers together.
2. Protect `main` without granting direct write exceptions. Trusted jobs use `contents: write` for the service ledger, tags and releases, not to update `main`. The permission is not path-scoped: check branch and tag rules and restrict workflow edits. Do not grant write permissions or secrets to forks. Do not enable publication if the [ledger](#queue-and-recovery) cannot be protected or the constraints below cannot be met.
3. Land the workflows through an approved PR. Do not assume they will process their own rollout. Before the next merge, record the verified post-rollout `main` SHA as the [starting boundary](#verify-the-merge-result). A run without `DSH_RELEASE_BASE_SHA` stops. After configuration, request an empty continuation on `main`: an unchanged base must produce no new releases. If the rollout itself needs to be released, agree on that separately before selecting the boundary.
4. Use a test PR to confirm actual `pull_request` check names: `Проверка заметок и версий`, then `Проверка коммита PR` with `Анализ исходников`, `Сборка и тестирование` and `Упаковка проверенных пакетов`. The packaging suffix contains a changing label hash. Do not require a name with a specific hash. Verify that failure of each job blocks the merge even after a label change and a successful `pull_request_target`: a skipped job can count as successful. If the complete workflow cannot be required, agree on a separate fixed-name final check before rollout. Do not substitute publication or description edits for validation.
5. Check the first release as described below and replay it without new writes. To roll back, pause merges and publication, then wait for active jobs to stop. Reconcile and preserve the ledger, tags, drafts, archives and starting boundary. Keep required checks working for the rollback PR: agree on any name changes and verify replacements before retiring previous checks. Restore code via PR without automatically reactivating legacy publication. Do not release PR #8 retroactively or remove its tags without a separate decision.

If `main` requires a [GitHub merge queue](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks#status-checks-with-github-actions-and-a-merge-queue), stop: this workflow does not handle `merge_group`. This is separate from the release queue. Keep protection in place and agree on event support and merge ownership checks before rollout.

For internal PR descriptions, allow the trusted job to read contents and Actions runs and edit pull requests (`pull-requests: write`). No branch write access is needed. Before rollout, use a separate repository to check that `main` is the default branch, policy allows these permissions and GitHub returns the run name, number and attempt. The trusted job is unavailable until the workflow lands on the default branch.

Allow only trusted contributors to push to internal branches. Publication and cleanup use code from `main`. If the trusted workflow is not yet on `main` or policy blocks cleanup, coordinate with the owner before removing only the verified preview release and tag of a closed or retargeted PR.

**GitHub limitation.** If the target commit adds or modifies `.github/workflows/` files relative to `main`, [creating](https://docs.github.com/en/rest/releases/releases#create-a-release) or [updating](https://docs.github.com/en/rest/releases/releases#update-a-release) a release requires `Workflows: write`, which `GITHUB_TOKEN` cannot receive (`404` or `403`). Validation still runs. Publication fails before removing the previous release. If the branch is simply behind, update it from `main`. Intentional workflow changes require a separate owner decision on publisher privileges. Never pass that access to validation or builds.

## Preview a branch

1. Push a `feature/` or `bugfix/` branch to this repository and open a PR into `main`. Do not bump the version just for a preview. PRs from forks and branches in other categories do not get a preview release.
2. Wait for full [PR validation](../.github/workflows/pr-validation.yml) and [preview publication](../.github/workflows/pr-preview.yml). From stable Release `1.1.2`, run 42 for PR 8 with no release label or with `release:skip` packs `1.1.3-pr.8.42.1` on its first attempt. Only the packaging copy changes. All validation jobs including packaging must pass in the same attempt. If labels or the latest Release changed, or a build was skipped, rerun **all jobs** of the newest validation with current labels. If its label snapshot is stale, trigger a new validation rather than replaying the old event.
3. Copy the URL from the last publication step: `https://github.com/BlindGazer/DSH/releases/download/pr-<PR-number>/<package-directory>.tgz`. The exact bytes are published without rebuilding. Installed plugins do not auto-update. Failed PR checks leave the previous release in place. During replacement the URL is unavailable: the previous preview is removed and the draft is published only after every archive SHA-256 matches. If interrupted, rerun publication for the current run. For `release:skip` without notes the description links to the PR.

[Cleanup](../.github/workflows/pr-cleanup.yml) on closure or retargeting away from `main` rechecks the PR and ownership of both tag and release. Legacy names with and without task numbers are also cleaned up after successful migration. Do not create `pr-<number>` manually. Publication and cleanup share a per-PR queue and require `contents: write` and `pull-requests: read`; publication also needs `actions: read`. External edits between verification and a write are not atomic. [Immutable releases](https://docs.github.com/en/code-security/concepts/supply-chain-security/immutable-releases) prevent tag reuse: do not disable protection for automation. Check policy, permissions and repeat publication in a separate repository before rollout.

If uploading fails after the previous version has been removed, the URL stays unavailable until a successful retry. If GitHub omits the digest, the publisher downloads the asset and compares its bytes. Archives must contain regular npm files in ustar format without extended headers: up to 16 MiB per `.tgz`, 32 MiB uncompressed and 4,096 entries.

For legacy names of the form `<name>-v<version>`, cleanup looks through tag refs instead of guessing the name from the current branch. Deletion requires the exact owner annotation and, if a release exists, its own marker for the same PR. If access is denied or ownership is unclear, reconcile leftovers with the owner rather than deleting by name alone.

## Publish a stable version

Do not bump the branch version. `pnpm version:sync --check` checks local manifests for consistency without writing. PR labels at merge determine the release type, not commit messages or the local version. For example, starting from the last confirmed stable release `1.1.2`:

| PR label | Result |
| --- | --- |
| No release label | `patch`: `1.1.3` |
| `release:minor` | `1.2.0` |
| `release:major` | `2.0.0` |
| `release:skip` | No stable release. Checks still run, notes are optional, and future builds include the code. |

Other labels do not affect the version. For combined changes, select one label for the largest compatibility impact. Two or three release labels block publication. On a PR without merge conflicts, manually add or remove a label and wait for the new check. No new commit is needed. GitHub does not start this check when a workflow changes labels using the [built-in `GITHUB_TOKEN`](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow#triggering-a-workflow-from-a-workflow).

### Verify the merge result

The [stable release workflow](../.github/workflows/release.yml) has no `push` trigger. Closing without merging does not start a build. Before enabling it, the owner must verify with real events in a separate repository that [activity on `main`](https://docs.github.com/en/rest/repos/repos#list-repository-activities) distinguishes `push` from `pr_merge` and the [commit lookup](https://docs.github.com/en/rest/commits/commits#list-pull-requests-associated-with-a-commit) returns the single PR that introduced the final commit to the default branch. Compare its number and `merge_commit_sha` with the closing event. For merge, squash and rebase, compare `before..after` with the actual branch update. Do not count PR commits to derive this range. Three nested PRs merged through one umbrella PR must have one owner. A direct push indirectly closing PRs must have none. Stop on ambiguity.

Only after verification, set the Actions variable `DSH_RELEASE_BASE_SHA` to the full `main` SHA immediately before the first update to process. Do not backdate it to release PR 8. Checks, build and packaging reproduce one SHA in separate checkouts. The publisher sends only an annotated tag with archive SHA-256 hashes, without updating working branches. Publication requires `contents: write` and permission to create numeric tags. If workflows have since changed on `main`, check the `Workflows: write` limitation above.

After publication, substitute the actual release number for `1.2.0`. In a verification clone, run `git fetch origin tag 1.2.0`, `git rev-list --parents -1 1.2.0`, `git diff 1.2.0~1 1.2.0`. The sole parent must be `after`, and only root and package `version` fields may change. Verify the full package set, every embedded version and the RU/EN notes.

### Queue and recovery

The workflow stores original labels and boundaries **before entering the queue**. On the first event it creates an orphan service branch `dsh-release-ledger` unrelated to `main`. The owner must first check that the name is free, allow creation and fast-forward updates by the workflow, and prevent manual writes, deletion and force pushes. Do not merge it into working branches. Its only file, `journal.json`, stores the source event (`event`), assignment (`plan`), pre-tag SHA-256 hashes (`assets`) and published release ID (`done`) by PR number. A skip needs only `event`. No entry replaces a previous one, even after labels change.

The [queue processor](../.github/workflows/release-queue.yml) follows updates from the rollout boundary, not delivery time. Each pass builds at most one release. If further merges remain, a separate job with `actions: write` sends `workflow_dispatch` to continue on `main`. The built-in token [can trigger that event](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow#triggering-a-workflow-from-a-workflow). There is no automatic retry loop without a successful release. Starting at `1.1.2`, A (`minor`), direct push, S (`skip`), B (`patch`) yield A `1.2.0` and B `1.2.1` even if B registers first.

1. **Missing source event.** Find the first affected range and PR in the Actions log. Rerun the entire original closing workflow. Absence does not prove a direct push. If the original run is unavailable, an administrator must verify both boundaries, the direct owner and **all labels at merge time** from preserved evidence. Current labels are insufficient. Do not guess missing data.
2. **Confirmed manual reconciliation.** In Actions → «Стабильный выпуск» → Run workflow, select `main` and provide `recovery` on one line, replacing placeholders with verified values: `{"number":42,"before":"<40 hex>","after":"<40 hex>","labels":["release:minor"],"reason":"Archived closing event, record 42"}`. Use `[]` if there were no labels. Do not include secrets: the journal records the reason and reviewer. Existing event data cannot be overridden.
3. **Registered event, failed operation.** Fix the cause and run the same workflow on `main` with **empty** `recovery`, without merging again. Check the recorded number, snapshot, annotated tag and hashes. A finished release is verified without a rebuild. For a partial draft the rebuilt archives must be byte-identical; only missing files are uploaded. Stop and agree on recovery with the owner if a foreign tag, corrupted data or persistent failure blocks progress. Never move the tag, delete the ledger or manually increment the version.

If publication succeeded but the job stopped before passing `more`, replaying the publisher confirms that same snapshot and signals any following merges. If run artifacts are unavailable, use an empty continuation.

After an [HTTP 502 upload failure](https://docs.github.com/en/rest/releases/assets#upload-a-release-asset), GitHub may leave an empty `starter` entry. On retry the workflow removes only a single such entry in a verified draft after rechecking its ID, expected name, zero size and absent digest. It never deletes uploaded files. Unexplained data requires manual reconciliation.

An empty continuation compares the full history against the protected ledger but remotely audits only the last completed release and the pending item. To check an older PR, rerun its original workflow if [still available](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs) (within 30 days, at most 50 reruns). Otherwise manually check the assignment and release ID against the ledger, tag annotation and parent, body and SHA-256 of downloaded archives without writing anything.

REST checks and writes are not atomic. Avoid concurrent manual publication. Monitor [API limits](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api), activity history availability and the 4 MiB journal limit. Before reaching any limit agree on a verified new boundary and journal preservation. Changing the variable alone is not recovery.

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

| What to install | Example URL for Router |
| --- | --- |
| Latest stable release | `https://github.com/BlindGazer/DSH/releases/latest/download/dsh-agents-router.tgz` |
| Specific stable release or rollback | `https://github.com/BlindGazer/DSH/releases/download/1.1.2/dsh-agents-router.tgz` |
| Latest published build of an open PR (example number: 8) | `https://github.com/BlindGazer/DSH/releases/download/pr-8/dsh-agents-router.tgz` |

`latest` selects the latest stable release at install time but does not enable automatic updates. URLs illustrate the format, not the availability of any particular build. Copy the actual URL from the release or the final step of [preview publication](../.github/workflows/pr-preview.yml). It stays the same until the PR closes or changes base. After installation, compare the package version with the intended attempt. To roll back, install a compatible stable release by its exact URL.

In DSH Desktop, open **Plugins** > **Add plugin**, paste the full URL without quotes, select **Install**, and then select **Enable now**. Restart if DSH prompts you. Example for the separate `web` CLI profile:

```powershell
dsh plugin --profile web add 'https://github.com/BlindGazer/DSH/releases/download/1.1.2/dsh-agents-router.tgz'
```
