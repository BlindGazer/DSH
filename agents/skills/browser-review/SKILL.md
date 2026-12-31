---
name: browser-review
description: Verify real rendered DSH UI, an existing project demo, or a standalone mockup in a browser. Use for visual evidence, computed layout, themes, localization, keyboard interaction, and optional Playwright checks, not source-only review or Vitest.
---

# Browser review

Record the exact target, UI state, expected outcome and build or artifact revision. Follow the [runbook](references/run.md): if the agent environment supports MCP, check for Playwright MCP first. If missing, explain how to connect it in that environment. Without MCP support, use the existing non-MCP routes. Browser review does not authorize a new server, installation, access to credentials, changes to a live profile, or edits to the implementation.

1. Map each required scenario to a reproducible path in its standard demo. Follow the [demo coverage and permission rules](../../agents.md#permanent-project-boundaries) for gaps, including host-only checks. Navigate to the requested screen and wait for its visible ready state, relevant images and fonts. Check whether the loaded assets match the requested revision; if unverified, label coverage accordingly.
2. Compare like with like: same locale, theme, data, panel width and scale. Measure the actual panel and control bounds and computed styles where available; check clipping, overflow and wrapping at narrow and typical widths. Review the captured images before describing visual results. For loading or transitions, observe the state or coordinate change; two still images alone do not prove there was no flicker.
3. Scope locators to the relevant surface. Prefer existing roles and visible names, labels or stable test IDs; do not add markup solely for a review. Use normal pointer and keyboard actions, not forced clicks or direct handler calls. Verify the visible result, focus and its return, and use the app's own theme switch when testing app themes. Record relevant console, page or request failures without exposing data. Use fixtures or mocks only on isolated targets, and label them as such.
4. Save only necessary sanitized evidence. Record target, revision, browser or tool, panel width, theme, locale, steps, expected and observed results. Separate live DSH, demo, mockup and source findings. Report missing capabilities instead of claiming a pass from a build, HTTP 200, JSDOM or an unviewed screenshot. Clean up the owned resources as described in the runbook.
