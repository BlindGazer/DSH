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
- **Decision:** Core Modal and Tabs share ar-modal, ar-modal-card and ar-tabs selectors with Router. Source overlap is proven, browser impact is not. Keep theme markers, slot IDs and the settings anchor. Do not edit Core or other plugins.

## 3. Progress and Completed Tasks
- Branch created from local main at 8fd3a6b. Proposal, design, both specification deltas and tasks passed strict validation. Production UI and SCSS remain unchanged.
- Release notes reset once for this branch. The pre-existing deletion of openspec/bugfix/bugfix/assets/select-not-fix-modal.png is unrelated. It became staged during planning. Preserve the owner's index and exclude this path from task commits.
- [x] 1.1 (92b6b24): standalone demo. HTTP, both transport aliases, package build/verify, npm pack dry run and network-free jsdom integration passed.
- [x] 1.2: five scenes, theme switching, independent settings slots and Core controls. 101 Router tests and pnpm fix/check passed. The static Vite entry (79 modules) excludes both Router styles, UI and transport. Combined mode mounts Router below the control in the same document. Demo clock uses metrics.lastUpdated and polling is paused.

## 4. Current State and Open Tasks
- **Status:** in-progress
- **Open Tasks:**
  - `[ ] 2.1`: Exclude temporary screenshots from Git and capture originals. No browser control was available during planning. Stop before UI edits if evidence is missing.
  - `[ ] 2.2`: Record computed values and matching rules in demo and live DSH.
  - `[ ] 3.1`: Localize settingsStyles.module.scss and the three settings entry points.
  - `[ ] 3.2`: Localize routerStyles.module.scss, JSX and state classes; update behavior tests.
  - `[ ] 3.3`: Verify compiled CSS, inline CSS and actual class names in client-bundle tests.
  - `[ ] 4.1`: Retake screenshots, compare, document results and add bilingual release notes.
  - `[ ] 4.2`: Independent UI and code review, repository checks, strict validation.
  - `[ ] 4.3`: Wait for owner acceptance before cleaning up temporary evidence.

## 5. Next Step for Resuming Agent
- Continue 2.1 using pnpm demo-agents-router. Obtain supported browser access or owner evidence before changing production styles. No browser screenshots yet. The Core CSS references unresolved Montserrat files; check actual font before comparisons. Do not reset release notes again.
