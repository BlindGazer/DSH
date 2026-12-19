---
description: General recommendations for working with code
---

# Avoid unnecessary code and actions

Remove code and configuration that have no effect within the scope of the task. Skip actions that change neither the result nor its verification.

## Before you write

Work directly with the current working tree, including local changes, regardless of branch or Git status. Preserve unrelated edits. Re-read affected files as needed instead of requiring a clean tree, a specific commit or matching hashes.

Read the task and the code it touches. List every place your change must reach: callers, tests, fixtures, config, exports. Check what your change could break for users: data it would destroy or expose, callers that stop working. That is scope. Extra features are not.

## The smallest complete change

Take the first option that fully works:

1. Does it need to exist? Skip features, options and flexibility nobody asked for, and name them in one line. A vague request ("build me X") gets the smallest version that does the core job.
2. Already in this codebase (a helper, component, service, pattern)? Use it the way the surrounding code does.
3. Standard library or a platform feature? Use it, unless the project has its own. A house component beats a native widget.
4. An installed dependency? Use it. Never add a dependency for a few lines.
5. Can it be one line a reader gets at a glance? One line.
6. Otherwise: the minimum code that works.

- Comment only the why the code cannot show, in one line.
- A shortcut with a known limit gets a code comment in this form: `shortcut: <the limit>, <when to upgrade>`.

## Remove unused code and keep documentation accurate

- Do not retain unused code, styles, or files. Before deleting, check actual consumers, including executable examples, framework callbacks, dynamic registrations, and cross-plugin contracts. Preserve behavior required by OpenSpec or project rules.
- Retain unused code only if the user explicitly requests it. Add a comment next to the retained code explaining why it was kept.
- Exports, tests that only exercise the candidate itself, and illustrative mentions are not by themselves evidence of use.
- In the same change, update or remove obsolete documentation. Do not leave references that describe deleted or nonexistent code, files, or behavior.

## Package directory layout

- Store package documentation in `docs/`; keep the primary `README.md` in the package root.
- Store static images and icons in `assets/` and reference package icons through the `icon` field in `package.json`.
- Keep package roots minimal: only essential manifests, the primary README, license, runtime patches, and required build or type configuration belong there. Do not place secondary documentation or static assets in the root.
