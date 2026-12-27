# [@kalex/dsh-workspace-manager](..)

[![DSH >=0.4.0-rc.1](https://img.shields.io/badge/DSH-%3E%3D0.4.0--rc.1-4B32C3)](https://github.com/deepseek-ai/deepseek-harness) [![TypeScript 7](https://img.shields.io/badge/TypeScript-7-3178C6)](https://www.typescriptlang.org/) [![React ^19.3.1](https://img.shields.io/badge/React-%5E19.3.1-61DAFB)](https://react.dev/) [![Vite 8](https://img.shields.io/badge/Vite-8-D97706)](https://vite.dev/) [![license ISC](https://img.shields.io/badge/license-ISC-568814)](../../../LICENSE.md)

> [GitHub BlindGazer/DSH](https://github.com/BlindGazer/DSH)

In the DSH workspace menu, choose **Edit workspace** to add folders, then **Access permissions** to protect additional folders from writes by DSH file tools. The same menu lets you open the project in VS Code or start a session in a separate Git worktree without switching branches in the main checkout. Based on [keatsyh/dsh-plugin-addir](https://github.com/keatsyh/dsh-plugin-addir).

## Installation

Use the URL below only if the latest stable GitHub release includes this plugin's `.tgz` archive. Release `1.0.0` has no such archive; install from a [local build](Setup_EN.md#from-a-local-checkout) instead.

**DSH Desktop:** open **Plugins** > **Add plugin**, paste `https://github.com/BlindGazer/DSH/releases/latest/download/dsh-workspace-manager.tgz`, select **Install**, then **Enable now**. Restart DSH if prompted. For a local build, enter the absolute path to the package directory in the same field instead of the archive URL.

**Terminal:** replace `web` with your CLI profile name. The Desktop app manages the `desktop` profile.

```powershell
dsh plugin --profile web add https://github.com/BlindGazer/DSH/releases/latest/download/dsh-workspace-manager.tgz
```

Stack: TypeScript, React, Cordis, Git, Vite, and Vitest.

[Examples in DSH](Examples_EN.md) | [Features](Features_EN.md) | [Installation and commands](Setup_EN.md) | [Русский](../README.md)
