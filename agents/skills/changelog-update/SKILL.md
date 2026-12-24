---
name: changelog-update
description: Update or review docs/changelog.md for the current release only. CI publishes the entire bilingual changelog to GitHub Releases.
---

1. **Select highlights.** Rewrite the whole draft around verified changes since the previous release: new capabilities, significant fixes, compatibility, safeguards and diagnostics. Keep new guarantees (settings survive upgrades) and UI changes that help users find or distinguish items. Skip unchanged behavior, minor tooltip and routine log changes, tests, CI and development tooling. If no highlights remain, summarize the actual work in one factual bullet per language.
2. **Group by topic.** Follow the [bilingual example](/docs/Versioning_EN.md#changelog). Lead with compatibility only when requirements change. For a changed DSH minimum, compare `engines.dsh` in both releases' plugin manifests and give both versions when verified. Use `### Product — Topic` (em dash only in these headings). Group related results across products under one topic; a product may appear under several topics.
3. **Write results, not instructions.** Give each distinct outcome one short `- ` bullet. Name the responsible product where needed. Keep exact identifiers and essential conditions, such as unmasked errors in chat versus masked secrets in logs. Leave clicks and upgrade steps to guides. Match sections, bullets, order and facts across languages.
