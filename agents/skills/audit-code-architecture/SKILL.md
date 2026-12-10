---
name: audit-code-architecture
description: Audit file placement, ownership, dependency boundaries, reuse and architecture across the repository or within a pre-merge change and its affected consumers.
---

# Audit code architecture

Read [evidence and handoff](../references/audit-handoff.md) first. Use the current module-architecture specification, global TypeScript and package rules, applicable client and host rules, and the `code-sharing` skill. Audit the design that exists, not the directory tree you would personally choose.

1. **Map ownership.** In project mode inventory the root, all workspace packages, build tooling, configuration, tests, examples, docs and assets. In change mode map only changed responsibilities and the callers, tests, exports, build boundaries and feature obligations they affect. Apply the remaining checks to this map, not to unrelated files in a touched package. Separate generated outputs and external fixtures from authored sources. Identify each package's shipped entries and public contracts from its manifest and build configuration. Follow registration, dynamic loading, test discovery, packaging and external consumers as well as static imports.
2. **Justify placement.** For every in-scope file be able to state responsibility, owner, runtime, consumers and why this directory is appropriate. Group identical rationales, then inspect exceptions individually. Check root clutter, misplaced assets, unreachable files, private types leaking through public barrels, mixed concerns, invented layers and dumping grounds named `common` or `utils`. Before recommending a move, name the better owner, why it helps and which references must follow. A folder name or file length proves nothing.
3. **Trace boundaries end to end.** Follow a real operation per feature from entry to contract, service, persistence and return where applicable. Check dependency direction, cycles and accidental coupling; shared models must not pull in React, DOM or Node runtime dependencies. Keep UI markup separate from effects/state; inspect host validation, path permissions, credential redaction, plugin failure containment, subscriptions and teardown. Check contracts, localization, error paths and tests at the boundary, not merely the presence of corresponding files.
4. **Distinguish reuse from resemblance.** Compare actual implementations, callers, inputs/outputs, invariants, error handling and reasons to change. Look for parallel copies of contracts, validation, parsing, hooks, service setup, build rules and UI primitives. Show both sites and the existing reusable owner or a minimal extraction. Keep intentional differences, independent runtime state and small coincidentally similar code apart. Do not introduce a shared dependency with an invalid layer direction.
5. **Verify distribution.** Resolve aliases through TypeScript, tests and bundler; distinguish internal source consumption from external published imports. Inspect package dependencies, exports, side effects, host/client splits and required styles/assets/declarations. Do not infer bundle contents or tree shaking from source size. Use release evidence only when tied to the audited snapshot (for example, a CI build at the candidate SHA with the same inputs). A local build report from another revision or before relevant local edits cannot prove what ships; record the limit instead.
6. **Evaluate alternatives.** For each claimed architectural or performance defect, show the specific failure, conflicting rule, repeated maintenance operation or measured cost. Compare keeping it as is with the smallest compatible fix. Check callers, tests and migration consequences; do not mandate patterns, new dependencies or faster code without evidence.

## Useful checks

Inventory: `git ls-files --cached --others --exclude-standard -- packages scripts configs` plus root workspace files. Search the inventory for a suspect symbol, import, alias or manifest entry; read its definition and relevant consumers. Check case-sensitive paths as shipped, not only Windows resolution.

Inspect root scripts before selecting diagnostics (`pnpm typecheck`, `pnpm lint`). A missing tool or stale build is not a source defect. For an execution handoff involving release boundaries, select `pnpm verify:code-sharing`, `pnpm verify:tree-shaking` or `pnpm verify` as applicable, after building; add the required repository completion checks.

Use the shared report format. Provide evidence for exceptions, not a file-by-file dump of healthy paths. Route purely visual or editorial issues to their own audits.
