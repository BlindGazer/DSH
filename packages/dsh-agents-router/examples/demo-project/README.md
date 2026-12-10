# Router demo project

[![DSH >=0.2.2-rc.5](https://img.shields.io/badge/DSH-%3E%3D0.2.2--rc.5-4B32C3)](https://github.com/deepseek-ai/deepseek-harness) [![TypeScript 7](https://img.shields.io/badge/TypeScript-7-3178C6)](https://www.typescriptlang.org/) [![React 18 / 19](https://img.shields.io/badge/React-18_%2F_19-61DAFB)](https://react.dev/) [![license ISC](https://img.shields.io/badge/license-ISC-568814)](../../../../LICENSE.md)

To try the router, open this directory as a DSH project. The example instructions are in `agents/`.

## Example paths and expected routing

| Path | Expected managed instructions |
| --- | --- |
| `src/front/components/AccessibleButton.tsx` | Global baseline and TypeScript rule; `front/agents.md`, frontend rule, and front area component rule |
| `src/front/admin/permissions.ts` | Global baseline and TypeScript rule; `front/agents.md`, frontend rule, and `front/admin/agents.md`; the component rule only matches `*.tsx` |
| `src/private/config.ts` | Global baseline; TypeScript rule; private-source rule |
| `src/api/health.ts` or `src/core/format.ts` | Global baseline and TypeScript rule; the enabled `back` area adds `back/agents.md`; its C# rule does not match these TypeScript files |

A new session starts with an empty workset. Open **Router** > **Diagnostics** to inspect a path without adding it. To see the rules activate, open **Memory and Workset**, enter the path, and click **Add**. Reading or editing the file with supported DSH file tools can also add it to the workset. Search results do not automatically add files.

The root skill is available as `/review`; the frontend skill is `/front-review`. Their instructions are distinct. Try both over a frontend diff to observe the project/area prefixes and native DSH skill invocation policies. `agents/front/admin/` also demonstrates nested area inheritance without defining a separate skill.

To try different names for the instructions root, rules/skills folders, or main file, open **Router** > **Log and Project** > **Current project settings**. The sample JSON remains at `agents/dsh/agents-router.json` for the defaults; changing `instructionsRoot` moves the expected JSON location but does not move or copy files automatically.

All example code is synthetic. In particular, `src/private/config.ts` contains no credentials.
