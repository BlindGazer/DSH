# Session Memory: dsh-10-router-style-isolation

## 1. Initial Command and Goal
- **User Command:** Plan Router CSS isolation with subagents, create feature/dsh-10-router-style-isolation and OpenSpec artifacts, then work on the agreed tasks.
- **Goal:** Provide a standalone Router UI demo, capture evidence before edits, isolate both SCSS modules, and verify visual parity and unaffected neighbors in light and dark themes.

## 2. Clarifications and Decisions
- **Q:** Proceed with local Router styles and a real neighbor check? -> **A:** Yes, add a Core-style demo and explain how to prove the defect first.
- **Q:** Include both Router and settings modules? -> **A:** Yes, including the demo and before/after comparison.
- **Q:** Keep screenshots under the package? -> **A:** No. Keep them temporarily under the change instead.
- **Q:** Create dsh-10-router-style-isolation with temporary before/after/diff evidence? -> **A:** Yes, on the named feature branch. No image commits; remove only after owner acceptance, before archive.
- **Q:** Start implementation with the demo and keep production styles unchanged until baseline capture? -> **A:** Yes, start with the demo.
- **Q:** Browser tool or owner captures? -> **A:** Owner asked how the tool would connect and whether a new profile was needed. No choice yet. No profile creation, browser launch or configuration changes.
- **Q:** Replace the pre-edit browser gate with DOM and compiled CSS evidence? -> **A:** Yes. Update existing items 2.1, 2.2 and 4.x. Compare against ee74047. Browser screenshots and live DSH checks are a separate final step, not a prerequisite for implementation.
- **Q:** Update 4.3 or add a new task for InfoIcon? -> **A:** Update 4.3. The owner completed the visual check and removed the browser and screenshot requirement for the agent.
- **Q:** Include the plugin settings gear in 4.3? -> **A:** Yes. Match the OpenAI Hub icon-only action without changing the Router header.
- **Decision:** Core Modal and Tabs share ar-modal, ar-modal-card and ar-tabs selectors with Router. Source overlap is proven, browser impact is not. Keep theme markers, slot IDs and the settings anchor. Do not edit Core or other plugins.

## 3. Progress and Completed Tasks
- Branch created from local main at 8fd3a6b. Proposal, design, both specification deltas and tasks passed strict validation.
- Release notes reset once for this branch. The pre-existing deletion of openspec/bugfix/bugfix/assets/select-not-fix-modal.png is unrelated. It became staged during planning. Preserve the owner's index and exclude this path from task commits.
- [x] 1.1 (92b6b24): standalone demo. HTTP, both transport aliases, package build/verify, npm pack dry run and network-free jsdom integration passed.
- [x] 1.2: five scenes, theme switching, independent settings slots and Core controls. 101 Router tests and pnpm fix/check passed. The static Vite entry (79 modules) excludes both Router styles, UI and transport. Combined mode mounts Router below the control in the same document. Demo clock uses metrics.lastUpdated and polling is paused.
- [x] 2.1: 40 DOM fragments and both inline CSS files match the intended ee74047 baseline. Git exclusions checked. Temporary probe under screenshots; run with PHASE=after and pnpm --filter @kalex/dsh-agents-router exec vitest run --config ../../openspec/changes/dsh-10-router-style-isolation/screenshots/vitest.config.ts for comparison.
- [x] 2.2: Five Router and four settings rules matched independent Core markup in both themes. The isolation check rejects both original stylesheets.
- [x] 3.1: Local settings classes, self-contained buttons and Core control props. All three entry points passed light/dark interactions and focus checks. No settings rules matched the independent Core controls.
- [x] 3.2: Panel and state classes migrated across nine components, including responsive rules and keyframes. Vitest uses scoped CSS. 105 tests passed, including focus, selection and empty navigation clicks.
- [x] 3.3: Mounted the shipped client alongside real Core controls. Both inline and extracted CSS matched Core alone. Reintroducing each old stylesheet failed with the expected 5 and 4 extra rules. 106 Router tests, package build and verify passed.
- [x] 4.1: 40 paired DOM fragments matched without class names. No Router or settings rules matched Core in either theme. Declaration differences limited to removed scope markers and settings. See design.md. Bilingual release notes added.
- [x] 4.2: Independent reviewer approved the code after aligning root Vitest CSS compilation, keeping both dialogs closable on loading/error and interpolating demo path counts. Only the demo count changed in 14 of 40 captures. Repo fix/check, 639 tests in 101 files, build of all seven packages and strict validation passed. Both release tests passed after build.
- [x] 4.3: Core InfoIcon in the default Tooltip trigger and Core SettingsIcon in a small Button. Both themes passed hover, focus and settings action tests. Load the demo before spying on settings so the URL selects the requested slot. Repo fix/check/build and 641 tests passed.

## 4. Current State and Open Tasks
- **Status:** ready-for-review
- **Open Tasks:** None. The owner handled visual verification. No agent screenshots.

## 5. Next Step for Resuming Agent
- Owner requested archiving and confirmed sync of both capabilities and inclusion of the unrelated staged PNG deletion in the archive commit. The five new requirements and nine scenarios are in the main specs. Use the archived design record for comparison results, not the temporary probe.
