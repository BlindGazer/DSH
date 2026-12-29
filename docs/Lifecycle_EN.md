# Project lifecycle

[Русский](Lifecycle.md) | [Development](README_EN.md#development) | [Versions and notes](Versioning_EN.md)

> The images are mockups, not run reports. Run numbers, timings and statuses are illustrative.

## Choose a branch

A pull request targets `main`. Before creating a branch, an agent must agree on its exact name with the user. Opening a pull request requires separate permission. Only the human owner can merge into `main`; agents never do so, even with permission. See the [Git permissions rules](../agents/agents.md#branch-pull-request-and-merge-permissions).

The files changed determine the checks. Publication also depends on the **source** branch. The publication rules below apply to branches in this repository. Changes from forks receive checks without preview publication.

| Source branch | Before merge | After merge into `main` |
| --- | --- | --- |
| `feature/*` or `bugfix/*` | Checks and a preview update | Stable release for a new version |
| `feature/*` or `bugfix/*` with `release:skip` | Checks without packaging or publication | No release or version warning |
| Any other branch, such as `pipeline/checks` | Checks without packaging or publication | `Skipped`; no version bump needed |

`release:skip` is the only release control label. Other branches do not need it. Labels do not select a version. Changes limited to documentation, scripts or both produce no packages regardless of branch.

Apply `release:skip` at opening if no publication is needed. If the label changes later, rerun all jobs of the latest run or push a new commit to check the current label. The stable release uses the label at merge time. Editing the label after closing neither triggers nor cancels publication.

## Prepare a change

1. The agent automatically bumps the [branch version](Versioning_EN.md#branch-versions) when creating a branch intended for release. After merging `main` into it, the agent bumps again only if a new stable release equals or exceeds that version. The owner may override the number. CI checks and publishes the version but never bumps it.
2. For each independent change that belongs in a release, add a bilingual `docs/changes/<change-id>.md` file using the [example](Versioning_EN.md#changelog). Never edit, rename or delete notes already in `main`. Notes are optional with `release:skip`. Run the [local checks](Versioning_EN.md#prepare-packages).
3. Start release automation changes from current `main` and keep them separate from package code. Check changed scripts locally even when GitHub skips the build. Update dependent branches from `main` only after the human owner has merged the automation without a release.

## Pre-release: checks and preview packages

Opening a pull request creates one `Pre-release` run, even when it already has a label. The run title is the source branch name. A single push containing several commits checks only the last commit but considers all changes since the merge base. A new revision cancels unfinished checks for older revisions of the same request. Never publish stale results or interrupt a release write halfway through.

![Pre-release mockup: feature/DSH-0.4.0 with checks, description update and publication in one graph](assets/lifecycle/pre-release.png)

1. **Проверка изменений** (change checks) determines which jobs are needed. For scripts and documentation alone, check the changed paths, label and applicable notes. Project changes require full checks even with `release:skip`.
2. **Обновление описания** (description update) updates only the notes block for this request. **Расчёт версии** (version calculation) reads the version from source without writing it to the branch or creating commits.
3. **Статические проверки** (encoding, TypeScript without emitting files, Oxlint, Biome and dependencies) and **Сборка** (build) run independently. After a successful build, **Тесты** (tests) and **Проверка пакетов** (entry points, dependencies, tree-shaking and file contents) run in parallel.
4. **Упаковка** (packaging) prepares `.tgz` files in a temporary copy after checks pass. **Публикация** (publication) verifies that the commit, label and archives are current before writing to [GitHub Releases](https://github.com/BlindGazer/DSH/releases). **Очистка** (cleanup) reports what was deleted or why deletion was skipped.

Description updates, publication and cleanup are jobs in the same graph, not separate runs. Each job summary explains its purpose, result or reason for skipping. Only the branch name goes in the run title. GitHub adds the run number and event caption. Combine independent operations only if measurements under identical conditions show a time reduction of more than 20%.

### Find the current build

Remove the `feature/` or `bugfix/` prefix and lowercase the remaining branch name. This gives both the branch tag and the version suffix. The release title matches the package version.

| Branch | Source version | Title in Releases | Tag |
| --- | --- | --- | --- |
| `feature/DSH-0.4.0` | `1.1.3` | `1.1.3-dsh-0.4.0` | `dsh-0.4.0` |
| `bugfix/Router` | `1.1.3` | `1.1.3-router` | `router` |

The first successful publication creates a preview. Each subsequent publication updates **the same release**: it replaces the description and archives, updates the title if necessary and moves the tag to the latest verified commit. Archive contents can change without a version bump. Check the tagged commit before installation. Never overwrite a tag or release whose ownership cannot be confirmed.

## Release: merge into main

The `Release` run title is `main`. Stable releases run sequentially without cancelling earlier runs. A direct `push` to `main` does not trigger the workflow. Closing without merging may leave a `Skipped` entry in Actions and Checks only: no jobs run and no release or draft appears in Releases.

![Release mockup: main with version calculation, checks, packaging, publication and cleanup](assets/lifecycle/release.png)

For an eligible merge, **Расчёт версии** compares the source version with the last confirmed stable release. Drafts and previews are not the baseline.

- **New version.** After successful checks and packaging, publish the archives of this exact merge. For `1.1.3`, the title, tag and package versions are all `1.1.3`. The tag points to the merge result, not a later tip of `main`.
- **Unchanged version.** A warning before merge explains that no stable release will be created. After merge, the summary repeats the warning and stable packaging and publication are skipped. The warning itself does not block checks or merging. Intentional skips need no warning.
- **Publication failure.** This is not a version skip. Fix the cause and retry the original run for the same commit and version. Never move an occupied stable tag or mix archives from different attempts.

### Release changes that have already merged

Suppose the last stable tag is `1.1.2`. Two changes with notes have merged into `main`, but the version is still `1.1.2`. When creating the approved `feature/release-1.1.3` branch from current `main`, the agent sets `1.1.3`. For a separate release, include only the manifest version changes in the pull request and omit `release:skip`. Do not write the notes again. Alternatively, wait for the next release with project changes.

The stable release description compares **the commit tagged by the previous stable release** with **the commit produced by the releasing merge**. Combine all new notes under `docs/changes/` in that range by language, including both earlier changes. Once `1.1.3` is published, its tag becomes the next baseline. The pull request and preview descriptions use only notes from the current request.

If there are no new notes since the previous tag, add a note before merging and rerun the checks. Accumulated notes replace a new note only for a version-only change, not for a code change.

## What happens to a preview

| Event | Release, assets and tag |
| --- | --- |
| Closed without merging | Delete during the next eligible `Pre-release` or `Release` run if the request is still closed without merging. No dedicated cleanup run. |
| Stable release published and verified | In the same `Release` run, remove only that request's preview after checking the archives and download links. |
| Merged without creating a stable release | Leave them for the owner to remove manually. A later cumulative release does not delete them. |
| Publication interrupted | Keep them until a successful retry confirms publication. |

Recheck the request state and ownership of the release and tag before deletion. On a mismatch, delete nothing. Proposed code runs without write access. Only trusted code from `main` updates descriptions, publishes releases and deletes them. It treats archives as data, not executable code.
