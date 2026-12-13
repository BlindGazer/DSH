# Evidence and handoff for repository audits

An audit is read-only. Do not repair findings, update tasks, install tools, run a formatter, change a profile, or commit. Keep the report in chat unless asked for a file. Read the current project and area rules. Respect ignore files, secret boundaries and tool access rules; inspect repository scripts for side effects before running them.

## Select scope before running the domain checklist

- **Project** (periodic, entire project, or unqualified audit): inspect the current working tree across the named domain, including changes made directly on the main branch. Do not require an OpenSpec change or limit the inventory to recent commits. Use `git ls-files --cached --others --exclude-standard` with project exclusions. Honor explicit package or path limits.
- **Change** (pre-merge, named feature/change, or explicit diff): inspect only the selected change and its demonstrated impact. Identify the OpenSpec change ID when applicable. Do not infer the feature from an active proposal alone or limit the review to the last commit. Honor an explicitly requested comparison range.
- For a merge comparison, identify the actual target from the request or clear local evidence; never assume `main`. If the feature, required target or relevance of local edits is unclear, ask one focused question instead of expanding to a project audit.
- In both modes, work from the current working tree, including relevant staged, unstaged, deleted and untracked files. Run diagnostics there, never in another checkout. Do not switch branches, require a clean tree or verify revision or file hashes before starting or resuming work.
- Start the change checklist from the current edits and the selected feature's obligations. Read unchanged material only to check an affected consumer, translation, contract, theme or required but missing change. Compare before/after: report only defects introduced or worsened, or unmet obligations of this feature. Cite the causal path. Unrelated debt, other active changes and failures already present on the base are not feature tasks. A repository-wide diagnostic does not expand scope. If a domain has no relevant impact, state why and return no tasks for it.
- In both outputs identify the mode, repository and scope. Track what was examined, sampled, unavailable and not applicable. If any required part of that scope was not verified, label coverage partial even if no confirmed findings remain. A complete feature audit is not a verdict on the whole project.

## Evidence
- For each candidate, read the surrounding material, trace the actual consumer and check the applicable rule, supported behavior or owner decision. Try to disprove it: inspect exceptions, indirect use, versions and intentional differences. A search hit, opinion, passing test or unchecked task alone does not establish a defect. Prove absence by naming the scope and lookup method. Never disclose sensitive values.
- Record one ID per root cause: priority, observed vs expected, location (repository-relative path, line or stable symbol/heading), second source or reproducible check, and concrete impact. List other affected locations under the same ID. Rank by consequence: high = broken supported workflow, data or boundary at risk; medium = reproducible drift, ambiguity or maintenance cost; low = localized verified defect. Do not invent a quota.
- If the intended fix depends on product intent, conflicting rules or a consequential tradeoff, ask one question at a time in Russian, with options, consequences and a recommendation. Wait for the answer before finalizing affected tasks; record the decision. A skipped question is not approval. Separate unresolved items and verification limits from findings and executable work.

## Deliver exactly what the owner can use

1. **Short verdict in Russian.** Scope and coverage in one line; one line per confirmed ID with priority, impact and evidence link. State significant limits separately. If there are no confirmed problems, say so for the checked scope. If blocked, say why; do not imply a clean bill of health.
2. **A standalone execution prompt in Russian**, in a single copyable block, not a reference to this conversation. Fill in actual values, do not pass placeholders. Include:
   - Repository, objective, boundaries, rules to read and explicit non-goals. Point to current files and symbols, not a frozen checkout.
   - Confirmed decisions and dependencies. For each ordered task: finding ID, files/symbols, evidence, smallest requested change, behavior to preserve, observable acceptance criterion, and exact applicable check with expected outcome. Include cross-package, translation, link or consumer updates only where affected.
   - Work from the current files even if they have changed since the audit. Reassess each finding, skip resolved issues and preserve unrelated work. Ask only about unresolved decisions. Report completed IDs, checks and remaining limits. Apply repository completion checks to the actual change type; do not require builds for prose alone. Do not authorize unrelated edits or commits.

A clean domain audit is not merge approval. Report required acceptance checks separately as passed, failed or unverified; existing failures may block acceptance without becoming feature findings. Do not run mutating acceptance steps during a read-only audit. When several audits are requested, keep each domain verdict visible and assign one owner/task per shared root cause so separate prompts cannot prescribe conflicting repairs.

If the confirmed task list is empty, the handoff is a single explicit no-op: no changes requested. Never turn optional redesigns, unverified suspicions or missing access into repair tasks.
