# @kalex/dsh-agents-router

[![DSH >=0.2.2-rc.5](https://img.shields.io/badge/DSH-%3E%3D0.2.2--rc.5-4B32C3)](https://github.com/deepseek-ai/deepseek-harness) [![TypeScript 7](https://img.shields.io/badge/TypeScript-7-3178C6)](https://www.typescriptlang.org/) [![React 18 / 19](https://img.shields.io/badge/React-18_%2F_19-61DAFB)](https://react.dev/) [![Vite 8](https://img.shields.io/badge/Vite-8-D97706)](https://vite.dev/) [![license ISC](https://img.shields.io/badge/license-ISC-568814)](../../../LICENSE.md)

A DeepSeek Harness plugin that loads project rules based on paths and makes project skills available to invoke through DSH. For example, you can associate React rules with files under `src/front/`.

## Installation

Use the URL below only if the latest stable GitHub release includes this plugin's `.tgz` archive. Release `1.0.0` has no such archive; install from a [local build](Setup_EN.md#from-a-local-checkout) instead.

**DSH Desktop:** open **Plugins** > **Add plugin**. Enter `https://github.com/BlindGazer/DSH/releases/latest/download/dsh-agents-router.tgz` or enter the absolute path to `packages/dsh-agents-router` in a built local checkout in the same field. Click **Install**, then **Enable now**. If DSH asks for a restart to activate the plugin, restart the app.

**Terminal:** replace `web` with your CLI profile name. The Desktop app manages the `desktop` profile.

```powershell
dsh plugin --profile web add https://github.com/BlindGazer/DSH/releases/latest/download/dsh-agents-router.tgz
```

- [Installation and commands](Setup_EN.md)
- [Settings and routing](Features_EN.md)
- [Examples in DSH](Examples_EN.md)
- [Русский](../README.md)
