# [@kalex/dsh-openai-hub](..)

[![DSH >=0.3.0-rc.5](https://img.shields.io/badge/DSH-%3E%3D0.3.0--rc.5-4B32C3)](https://github.com/deepseek-ai/deepseek-harness) [![CLI: Node.js ^24.22.3 or >=26.13.1](https://img.shields.io/badge/CLI_Node.js-%5E24.22.3_%7C%7C_%3E%3D26.13.1-147D73)](https://nodejs.org/) [![TypeScript 7](https://img.shields.io/badge/TypeScript-7-3178C6)](https://www.typescriptlang.org/) [![React ^19.3.1](https://img.shields.io/badge/React-%5E19.3.1-61DAFB)](https://react.dev/) [![Vite 8](https://img.shields.io/badge/Vite-8-D97706)](https://vite.dev/) [![license MIT](https://img.shields.io/badge/license-MIT-568814)](../LICENSE)

> [GitHub BlindGazer/DSH](https://github.com/BlindGazer/DSH)

A DeepSeek Harness (DSH) plugin for signing into ChatGPT accounts and using their available OpenAI Codex models without an OpenAI Platform API key. Models from all accounts appear in the `OpenAI Hub` group; settings and quotas are separate for each account. Based on [gooosie/dsh-openai-codex-auth](https://github.com/gooosie/dsh-openai-codex-auth).

## Proxy for OpenAI Hub requests

In a compatible proxy plugin such as [DSH Proxy Provider](../../dsh-proxy-provider/docs/README_EN.md), select a proxy profile only on the **OpenAI Hub** (`openai-hub`) row. This is the shared route for all accounts, not the proxy profile name or the [Provider ID in account settings](Features_EN.md#accounts-and-sign-in). You do not need to assign the same profile to the `openai` or `openai-codex` rows.

Hub tags its server-side requests with `openai-hub`, including sign-in, token exchange and refresh, model catalog and quotas, limit resets, and model requests. DSH Proxy Provider uses only the `openai-hub` binding. Without that binding, requests use the Host's normal network path, not another provider's domain binding. If the assigned proxy is unavailable, the request is not retried directly. Hub does not read proxy settings or require a proxy plugin. The verification page on a computer or phone uses the browser's network settings.

## Installation

Use the URL below only if the latest stable GitHub release includes this plugin's `.tgz` archive. Release `1.0.0` has no such archive; install from a [local build](Setup_EN.md#from-a-local-checkout) instead.

**DSH Desktop:** open **Plugins** > **Add plugin**, paste `https://github.com/BlindGazer/DSH/releases/latest/download/dsh-openai-hub.tgz`, select **Install**, then **Enable now**. Restart DSH if prompted. For a built local package, enter its absolute path in the same field instead of the archive URL. See the [general Desktop installation instructions](../../../docs/README_EN.md#dsh-desktop).

**Terminal:** replace `web` with your CLI profile name. The Desktop app manages the `desktop` profile.

```powershell
dsh plugin --profile web add https://github.com/BlindGazer/DSH/releases/latest/download/dsh-openai-hub.tgz
```

Stack: TypeScript, React, Cordis, pi-ai, Vite, and Vitest.

[Examples in DSH](Examples_EN.md) | [Features](Features_EN.md) | [Installation and verification](Setup_EN.md) | [Security](Security_EN.md) | [Русский](../README.md)
