# [@kalex/dsh-logger](../README.md)

[![DSH >=0.4.0-rc.1](https://img.shields.io/badge/DSH-%3E%3D0.4.0--rc.1-4B32C3)](https://github.com/deepseek-ai/deepseek-harness) [![TypeScript 7](https://img.shields.io/badge/TypeScript-7-3178C6)](https://www.typescriptlang.org/) [![React ^19.3.1](https://img.shields.io/badge/React-%5E19.3.1-61DAFB)](https://react.dev/) [![Vite 8](https://img.shields.io/badge/Vite-8-D97706)](https://vite.dev/) [![license ISC](https://img.shields.io/badge/license-ISC-568814)](../../../LICENSE.md)

> [GitHub BlindGazer/DSH](../../../README.md)

A DeepSeek Harness (DSH) plugin that writes logs for participating packages to JSONL files. File names replace `/` with `-`, so two packages can share a file: `@scope-a/b` and `@scope/a-b` both write to `@scope-a-b.jsonl`. Set the directory, log level, and size limit under **Plugins** > **Plugin logs** > **Settings**. Logging is off by default.

## Installation

Use the URL below only if the latest stable GitHub release includes this plugin's `.tgz` archive. Release `1.0.0` has no such archive; install from a [local build](Setup_EN.md#from-a-local-checkout) instead.

**DSH Desktop:** open **Plugins**, select **Add plugin**, and enter `https://github.com/BlindGazer/DSH/releases/latest/download/dsh-logger.tgz` or the absolute path to the local build's package directory in the same field. Click **Install**, then **Enable now**. Restart DSH if prompted. Turn on logging separately in [DSH logger settings](Examples_EN.md).

**Terminal:** replace `web` with your CLI profile name. The Desktop app manages the `desktop` profile.

```powershell
dsh plugin --profile web add https://github.com/BlindGazer/DSH/releases/latest/download/dsh-logger.tgz
```

Stack: TypeScript, Cordis, React, Vite, and Vitest. To connect your own package, use `@kalex/dsh-logger-core`.

[Setup](Setup_EN.md) | [Features](Features_EN.md) | [Settings example](Examples_EN.md) | [Security](Security_EN.md) | [Русский](../README.md)
