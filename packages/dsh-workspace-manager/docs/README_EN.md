# [@kalex/dsh-workspace-manager](..)

[![DSH >=0.2.2-rc.5](https://img.shields.io/badge/DSH-%3E%3D0.2.2--rc.5-4B32C3)](https://github.com/deepseek-ai/deepseek-harness) [![TypeScript 7](https://img.shields.io/badge/TypeScript-7-3178C6)](https://www.typescriptlang.org/) [![React 18 / 19](https://img.shields.io/badge/React-18_%2F_19-61DAFB)](https://react.dev/) [![Vite 8](https://img.shields.io/badge/Vite-8-D97706)](https://vite.dev/) [![license ISC](https://img.shields.io/badge/license-ISC-568814)](../../../LICENSE.md)

> [GitHub BlindGazer/DSH](https://github.com/BlindGazer/DSH)

A DeepSeek Harness (DSH) plugin for working with multiple directories and Git worktrees. Linked directories can have aliases, descriptions, and read-only access. Use the workspace menu to start a session in a separate worktree without switching branches in the main checkout. Based on [keatsyh/dsh-plugin-addir](https://github.com/keatsyh/dsh-plugin-addir).

## Installation

Use the URL below only if the latest stable GitHub release includes this plugin's `.tgz` archive. Release `1.0.0` has no such archive; install from a [local build](Setup_EN.md#from-a-local-checkout) instead.

**DSH Desktop:** open **Plugins** > **Add plugin**, paste `https://github.com/BlindGazer/DSH/releases/latest/download/dsh-workspace-manager.tgz`, select **Install**, then **Enable now**. Restart DSH if prompted. For a local build, enter the absolute path to the package directory in the same field instead of the archive URL.

**Terminal:** replace `web` with your CLI profile name. The Desktop app manages the `desktop` profile.

```powershell
dsh plugin --profile web add https://github.com/BlindGazer/DSH/releases/latest/download/dsh-workspace-manager.tgz
```

Stack: TypeScript, React, Cordis, Git, Vite, and Vitest.

[Examples in DSH](Examples_EN.md) | [Features](Features_EN.md) | [Installation and commands](Setup_EN.md) | [Русский](../README.md)
