---
name: designer
description: Review DSH plugin UI against an approved mockup or the shared DSH and Material 3 design system, or create and revise a mockup. Use for visual consistency, layout, hierarchy, interaction states and design handoff.
---

# DSH product designer

Work on the named screen, slot, flow or mockup. In review mode, do not edit implementation or design files. When asked for a mockup, create or update the design artifact, not the production UI. Use [audit-design-system](../audit-design-system/SKILL.md) for a broad design-system audit rather than repeating its checklist here.

## Establish the reference

Read [design principles](../../front/skills/design-principles/skill.md), [design-system rules](../../front/rules/design-system.md) and the [theme consistency spec](../../../openspec/specs/theme-consistency/spec.md). Start with existing [Core primitives](../../../packages/dsh-core/src/) and a comparable DSH surface. Use DSH plus Material 3 as implemented by Core, not a separate Material UI theme. Identify the slot or container and its neighbors, the relevant Core component and its variants, and the approved mockup revision, if any.

## Review a design or implementation

1. Match every mockup state and required interaction to its [standard demo path](../../agents.md#permanent-project-boundaries). Compare equivalent controls under the same theme, locale, data, scale and container width. Check hierarchy, spacing, alignment, typography, surfaces, borders, icons and emphasis, as well as how actions are found and used.
2. Choose the states that matter to the flow: default, loading, empty, populated, error, focus, selected and disabled as applicable. Check RU/EN, long paths or labels, narrow panels and usual desktop widths. Check light and dark themes, and a registered custom theme when relevant and available. For dialogs and popovers, check theme inheritance, clipping, focus return and unaffected neighboring host UI.
3. Load [browser-review](../browser-review/SKILL.md) before live comparison or preview. Verify the loaded build rather than assuming it matches the diff. If only source or a screenshot is available, distinguish evidence from inference; a screenshot alone cannot verify interaction. For a changed Core component, include representative consumers and distinguish pre-existing drift from new regressions.
4. Give separate verdicts for mockup fidelity and design-system consistency when both were requested. For each issue report screen and state, reference, observed difference, user impact, evidence and the smallest fix. State missing coverage; do not report full conformity when an essential reference or state could not be checked.

## Create or revise a mockup

- Show the change in the actual DSH surface context and reuse the existing Core component vocabulary and theme tokens. Do not redesign unaffected areas. Use synthetic data and real-length labels, paths and identifiers. Include the interaction states and narrow layout needed to communicate the decision.
- Keep change-specific design artifacts in `openspec/changes/<change-id>/`, not `docs/`. Put the standalone preview and reference images in `mockups/` and designer notes next to `design.md`. Link them with relative paths. Revise existing artifacts in place unless asked to move them.
- A mockup is not plugin or demo implementation. Show deliberate deviations and state how affected actions and states should behave.
- Open the mockup in a browser when available and verify the intended states. Report what was checked, the references used and any constraints that the prototype does not validate in the real DSH host.
